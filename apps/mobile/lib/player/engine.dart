import 'dart:async';
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:video_player/video_player.dart';

/// Cómo está la reproducción en este momento.
class EngineState {
  const EngineState({
    this.playing = false,
    this.buffering = false,
    this.completed = false,
    this.failed = false,
    this.position = Duration.zero,
    this.duration = Duration.zero,
    this.size = Size.zero,
  });

  final bool playing;
  final bool buffering;
  final bool completed;
  final bool failed;
  final Duration position;
  final Duration duration;
  final Size size;
}

/// Lo que hace sonar un archivo. Está separado para poder probar el reproductor sin Android.
abstract class Engine {
  ValueNotifier<EngineState> get state;

  /// Carga [source], que es un archivo del teléfono o un enlace, y arranca en [from].
  Future<void> load(Uri source, Duration from);

  /// Va cargando [source] sin hacerlo sonar, para que [load] arranque enseguida.
  void prepare(Uri source);
  Future<void> play();
  Future<void> pause();
  Future<void> seek(Duration position);
  Future<void> unload();

  /// De 0 a 1. Vale también para lo que se cargue después.
  Future<void> setVolume(double volume);

  /// Las alturas que se pueden elegir (720, 480...). Vacío si hay una sola.
  Future<List<int>> qualities();

  /// Null es automático.
  Future<void> setQuality(int? height);
  Widget view();
  void dispose();
}

/// Usa ExoPlayer, que sigue sonando con la pantalla apagada y cambia de calidad solo.
class VideoEngine implements Engine {
  @override
  final state = ValueNotifier(const EngineState());
  final _controller = ValueNotifier<VideoPlayerController?>(null);
  double _volume = 1;

  /// Lo que sigue, ya cargado o en eso.
  ({Uri source, VideoPlayerController controller, Future<bool> ready})? _next;

  @override
  Future<void> load(Uri source, Duration from) async {
    final next = _next;
    if (next?.source != source) {
      await unload();
      return _start(_open(source), from, initialize: true);
    }
    _next = null;
    final before = _controller.value;
    final controller = next!.controller;
    _controller.value = controller;
    state.value = const EngineState();
    if (await next.ready) {
      try {
        await _start(controller, from);
      } finally {
        await before?.dispose();
      }
    } else {
      // No se pudo adelantar: se intenta como siempre.
      unawaited(controller.dispose());
      await before?.dispose();
      if (_controller.value == controller) await _start(_open(source), from, initialize: true);
    }
  }

  @override
  void prepare(Uri source) {
    if (_next?.source == source) return;
    _dropNext();
    final controller = _open(source);
    final ready = controller.initialize().then((_) => true, onError: (_) => false);
    _next = (source: source, controller: controller, ready: ready);
  }

  void _dropNext() {
    unawaited(_next?.controller.dispose());
    _next = null;
  }

  static VideoPlayerController _open(Uri source) {
    final options = VideoPlayerOptions(allowBackgroundPlayback: true);
    return source.isScheme('file')
        ? VideoPlayerController.file(File.fromUri(source), videoPlayerOptions: options)
        : VideoPlayerController.networkUrl(source, videoPlayerOptions: options);
  }

  Future<void> _start(
    VideoPlayerController controller,
    Duration from, {
    bool initialize = false,
  }) async {
    _controller.value = controller;
    controller.addListener(() => _publish(controller));
    if (initialize) await controller.initialize();
    if (_controller.value != controller) return;
    if (_volume < 1) await controller.setVolume(_volume);
    if (from > Duration.zero) await controller.seekTo(from);
    if (_controller.value != controller) return;
    await controller.play();
  }

  void _publish(VideoPlayerController controller) {
    if (_controller.value != controller) return;
    final value = controller.value;
    state.value = EngineState(
      playing: value.isPlaying,
      buffering: !value.isInitialized || value.isBuffering,
      completed: value.isCompleted,
      failed: value.hasError,
      position: value.position,
      duration: value.duration,
      size: value.size,
    );
  }

  @override
  Future<void> play() async => _controller.value?.play();

  @override
  Future<void> pause() async => _controller.value?.pause();

  @override
  Future<void> seek(Duration position) async => _controller.value?.seekTo(position);

  @override
  Future<void> unload() async {
    _dropNext();
    final controller = _controller.value;
    _controller.value = null;
    state.value = const EngineState();
    await controller?.dispose();
  }

  @override
  Future<void> setVolume(double volume) async {
    _volume = volume;
    await _controller.value?.setVolume(volume);
  }

  Future<List<VideoTrack>> _tracks() async {
    final controller = _controller.value;
    if (controller == null || !controller.isVideoTrackSupportAvailable()) return [];
    return controller.getVideoTracks();
  }

  @override
  Future<List<int>> qualities() async {
    final heights = (await _tracks()).map((track) => track.height).nonNulls.toSet().toList()
      ..sort((a, b) => b.compareTo(a));
    return heights.length > 1 ? heights : [];
  }

  @override
  Future<void> setQuality(int? height) async {
    final track = height == null
        ? null
        : (await _tracks()).where((track) => track.height == height).firstOrNull;
    await _controller.value?.selectVideoTrack(track);
  }

  @override
  Widget view() => ValueListenableBuilder(
    valueListenable: _controller,
    builder: (context, controller, _) => controller == null
        ? const SizedBox.expand()
        : ValueListenableBuilder(
            valueListenable: controller,
            builder: (context, value, child) => Center(
              child: AspectRatio(
                aspectRatio: value.isInitialized && value.size.height > 0
                    ? value.aspectRatio
                    : 16 / 9,
                child: child,
              ),
            ),
            child: VideoPlayer(controller),
          ),
  );

  @override
  void dispose() {
    unawaited(unload());
  }
}
