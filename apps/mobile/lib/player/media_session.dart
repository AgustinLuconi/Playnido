import 'dart:async';

import 'package:audio_service/audio_service.dart';

import '../covers.dart';
import '../models.dart';
import 'player.dart';
import 'queue.dart';

/// Muestra lo que suena en la notificación y en la pantalla bloqueada, y recibe sus botones.
///
/// Android mantiene viva la app con la pantalla apagada mientras esto dice que está sonando.
class MediaSession extends BaseAudioHandler {
  static Future<MediaSession> start() => AudioService.init(
    builder: MediaSession.new,
    config: const AudioServiceConfig(
      androidNotificationChannelId: 'reproduccion',
      androidNotificationChannelName: 'Lo que está sonando',
      androidNotificationIcon: 'drawable/ic_notificacion',
      androidNotificationOngoing: true,
    ),
  );

  Player? _player;
  Covers? _covers;

  void attach(Player player, Covers covers) {
    detach();
    _player = player..addListener(_publish);
    _covers = covers;
  }

  void detach() {
    _player?.removeListener(_publish);
    _player = null;
    playbackState.add(PlaybackState());
    mediaItem.add(null);
  }

  void _publish() {
    final player = _player!;
    final item = player.current;
    if (item == null) {
      playbackState.add(PlaybackState());
      mediaItem.add(null);
      return;
    }
    _show(item, player.duration);
    playbackState.add(
      PlaybackState(
        controls: [
          MediaControl.skipToPrevious,
          player.wanted ? MediaControl.pause : MediaControl.play,
          if (player.hasNext) MediaControl.skipToNext,
        ],
        androidCompactActionIndices: [0, 1, if (player.hasNext) 2],
        systemActions: const {MediaAction.seek},
        processingState: player.loading ? AudioProcessingState.loading : AudioProcessingState.ready,
        // Entre tema y tema sigue en "sonando": si no, Android podría dormir la app.
        playing: player.wanted,
        updatePosition: player.position.value,
        speed: player.playing ? 1 : 0,
      ),
    );
  }

  void _show(Media item, Duration duration) {
    final cover = _covers!.ready(item);
    final shown = MediaItem(
      id: item.id,
      title: item.title,
      artist: item.artist,
      album: item.album,
      duration: duration,
      artUri: cover?.uri,
    );
    final before = mediaItem.value;
    if (before?.id == shown.id &&
        before?.title == shown.title &&
        before?.artist == shown.artist &&
        before?.duration == shown.duration &&
        before?.artUri == shown.artUri) {
      return;
    }
    mediaItem.add(shown);
    if (cover == null && item.coverUrl != null) {
      unawaited(
        _covers!.get(item).then((file) {
          if (file != null && _player?.current?.id == item.id) _publish();
        }),
      );
    }
  }

  @override
  Future<void> play() async => _player?.play();

  @override
  Future<void> pause() async => _player?.pause();

  @override
  Future<void> seek(Duration position) async => _player?.seek(position);

  @override
  Future<void> skipToNext() async => _player?.next();

  @override
  Future<void> skipToPrevious() async => _player?.previous();

  @override
  Future<void> setRepeatMode(AudioServiceRepeatMode repeatMode) async =>
      _player?.setRepeat(switch (repeatMode) {
        AudioServiceRepeatMode.none => Repeat.off,
        AudioServiceRepeatMode.one => Repeat.one,
        _ => Repeat.all,
      });

  @override
  Future<void> stop() async {
    await _player?.stop();
    await super.stop();
  }
}
