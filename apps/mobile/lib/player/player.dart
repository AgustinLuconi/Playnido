import 'dart:async';

import 'package:flutter/widgets.dart';

import '../api.dart';
import '../downloads.dart';
import '../library.dart';
import '../models.dart';
import '../rhythm.dart';
import 'engine.dart';
import 'queue.dart';
import 'resume.dart';
import 'source.dart';

/// Reproduce la biblioteca: qué suena, qué sigue y cómo está.
class Player extends ChangeNotifier {
  Player(this._library, this._downloads, this._sources, this._engine) {
    _engine.state.addListener(_onEngine);
    _library.addListener(_onLibrary);
  }

  static const _saveEvery = Duration(seconds: 10);

  /// Cuánto hay que escuchar para que quede en el historial.
  static const _countsAfter = Duration(seconds: 10);

  /// Cuánto tarda en bajar el volumen antes de apagarse sola, y en cuántos pasos.
  static const _fade = Duration(seconds: 10);
  static const _fadeSteps = 40;

  /// Cuánto antes del final se prepara lo que sigue.
  static const _ahead = Duration(seconds: 20);

  final Library _library;
  final Downloads _downloads;
  final Sources _sources;
  final Engine _engine;

  PlayQueue _queue = PlayQueue.empty;
  Repeat _repeat = Repeat.off;
  bool _audioOnly = false;
  bool _wanted = false;
  bool _loading = false;
  bool _retried = false;
  bool _ended = false;
  bool _hasAudio = false;
  int _request = 0;
  Timer? _sleep;
  DateTime? _sleepAt;
  bool _sleepAtEnd = false;

  /// Lo que se preparó para después, y de dónde sale. Null si no se pudo.
  ({String id, bool audioOnly, Future<Found?> source})? _next;

  /// El último lugar de la cola para el que ya se buscó con qué seguir.
  int? _extended;
  String? error;
  List<int> qualities = [];
  int? quality;

  Duration _lastPosition = Duration.zero;
  Duration _listened = Duration.zero;
  Duration _saved = Duration.zero;
  bool _counted = false;

  /// La posición va aparte: cambia varias veces por segundo y casi nada más la necesita.
  final position = ValueNotifier(Duration.zero);

  /// La posición en cada instante, para dibujar con la música.
  final clock = SmoothClock();

  PlayQueue get queue => _queue;
  Media? get current => _queue.current == null ? null : _library[_queue.current!.id];
  Repeat get repeat => _repeat;
  bool get audioOnly => _audioOnly;
  bool get canAudioOnly => (current?.isVideo ?? false) && _hasAudio;
  bool get showsVideo => (current?.isVideo ?? false) && !(_audioOnly && _hasAudio);
  bool get playing => _engine.state.value.playing;

  /// Si la persona quiere que suene, aunque todavía esté cargando.
  bool get wanted => _wanted;

  /// Si todavía no empezó a sonar lo que se eligió.
  bool get starting => _loading;
  bool get loading => _loading || (_wanted && _engine.state.value.buffering);
  bool get hasNext => _queue.neighbor(1, _repeat) != null;
  Size get videoSize => _engine.state.value.size;
  Duration get duration {
    final loaded = _engine.state.value.duration;
    return loaded > Duration.zero ? loaded : current?.duration ?? Duration.zero;
  }

  Widget view() => _engine.view();

  /// A qué hora se apaga sola, si se le pidió.
  DateTime? get sleepAt => _sleepAt;

  /// Si se apaga cuando termine lo que suena.
  bool get sleepAtEnd => _sleepAtEnd;

  void sleepIn(Duration time) {
    _clearSleep();
    _sleepAt = DateTime.now().add(time);
    _sleep = Timer(time - _fade, _fallAsleep);
    notifyListeners();
  }

  void sleepWhenDone() {
    _clearSleep();
    _sleepAtEnd = true;
    notifyListeners();
  }

  void cancelSleep() {
    _clearSleep();
    notifyListeners();
  }

  void _clearSleep() {
    _sleep?.cancel();
    if (_sleepAt != null) unawaited(_engine.setVolume(1));
    _sleep = null;
    _sleepAt = null;
    _sleepAtEnd = false;
  }

  void _fallAsleep() {
    var left = _fadeSteps;
    _sleep = Timer.periodic(_fade ~/ _fadeSteps, (_) async {
      left--;
      if (left > 0) return _engine.setVolume(left / _fadeSteps);
      _sleep?.cancel();
      await pause();
      cancelSleep();
    });
  }

  bool _playable(String id) =>
      (_library[id]?.isReady ?? false) && (!_library.offline || _downloads.isReady(id));

  /// Reproduce [list] empezando por [item]. Sin [item], desde el principio o al azar.
  Future<void> playAll(List<Media> list, {Media? item, bool shuffled = false}) {
    _library.see(list);
    // Lo elegido va siempre: si no se puede, hay que decir por qué.
    final ids = [
      for (final media in list)
        if (_playable(media.id) || media.id == item?.id) media.id,
    ];
    return _start(PlayQueue.of(ids, startId: item?.id, shuffled: shuffled));
  }

  Future<void> playAt(int index) => _start(_queue.at(index));

  Future<void> enqueue(Media item, {required bool next}) async {
    _library.see([item]);
    final empty = _queue.current == null;
    _queue = _queue.insert([item.id], next: next);
    if (empty) return _start(_queue);
    notifyListeners();
  }

  void removeFromQueue(int key) {
    _queue = _queue.remove(key);
    notifyListeners();
  }

  void moveInQueue(int from, int to) {
    _queue = _queue.move(from, to);
    notifyListeners();
  }

  void setShuffled(bool shuffled) {
    _queue = _queue.withShuffle(shuffled);
    notifyListeners();
  }

  void setRepeat(Repeat repeat) {
    _repeat = repeat;
    notifyListeners();
  }

  Future<void> next() async {
    final index = _queue.neighbor(1, _repeat);
    if (index != null) await playAt(index);
  }

  Future<void> previous() async {
    final index = _queue.neighbor(-1, _repeat);
    // Como en cualquier reproductor: primero vuelve al principio.
    if (position.value > const Duration(seconds: 3) || index == null) return seek(Duration.zero);
    await playAt(index);
  }

  Future<void> play() async {
    if (current == null) return;
    _wanted = true;
    if (error != null) {
      _retried = false;
      return _load(position.value);
    }
    notifyListeners();
    if (_ended) await seek(Duration.zero);
    await _engine.play();
  }

  Future<void> pause() async {
    _wanted = false;
    notifyListeners();
    await _engine.pause();
    _savePosition();
  }

  Future<void> toggle() => _wanted ? pause() : play();

  Future<void> seek(Duration target) async {
    final limited = target < Duration.zero
        ? Duration.zero
        : target > duration
        ? duration
        : target;
    _ended = false;
    _lastPosition = position.value = limited;
    await _engine.seek(limited);
    notifyListeners();
  }

  Future<void> setAudioOnly(bool audioOnly) async {
    if (_audioOnly == audioOnly) return;
    _audioOnly = audioOnly;
    if (current?.isVideo ?? false) return _load(position.value);
    notifyListeners();
  }

  Future<void> setQuality(int? height) async {
    quality = height;
    notifyListeners();
    await _engine.setQuality(height);
  }

  Future<void> stop() async {
    _savePosition();
    _clearSleep();
    _request++;
    _queue = PlayQueue.empty;
    _wanted = _loading = false;
    _next = null;
    error = null;
    position.value = Duration.zero;
    notifyListeners();
    await _engine.unload();
  }

  Future<void> _start(PlayQueue queue) async {
    _savePosition();
    _queue = queue;
    final item = current;
    if (item == null) return stop();
    _wanted = true;
    _retried = _counted = _hasAudio = false;
    _listened = Duration.zero;
    unawaited(_extend());
    await _load(Duration(milliseconds: (startPosition(item) * 1000).round()));
  }

  /// Al llegar a lo último de la cola suma cosas parecidas, para que no se corte.
  Future<void> _extend() async {
    final last = _queue.current;
    if (last == null || _queue.upcoming.isNotEmpty || last.key == _extended) return;
    if (!_library.autoplay || _library.offline || _repeat != Repeat.off) return;
    _extended = last.key;
    final found = await _library.related(last.id);
    // Mientras tanto pudo cambiar lo que suena o lo que sigue.
    if (_queue.current != last || _queue.upcoming.isNotEmpty) return;
    final queued = {for (final entry in _queue.entries) entry.id};
    final added = [
      for (final item in found)
        if (item.isReady && !queued.contains(item.id)) item.id,
    ];
    if (added.isEmpty) return;
    _queue = _queue.insert(added, next: false);
    notifyListeners();
  }

  void setAutoplay(bool autoplay) {
    _library.autoplay = autoplay;
    if (!autoplay) return;
    _extended = null;
    unawaited(_extend());
  }

  Future<void> _load(Duration from) async {
    final item = current!;
    final request = ++_request;
    error = null;
    _loading = true;
    _ended = false;
    qualities = [];
    quality = null;
    _lastPosition = _saved = position.value = from;
    notifyListeners();
    try {
      // Que lo anterior no siga sonando mientras se busca lo nuevo.
      await _engine.pause();
      final next = _next;
      _next = null;
      Found? source;
      if (next?.id == item.id && next?.audioOnly == _audioOnly) source = await next!.source;
      source ??= await _sources.find(item, audioOnly: _audioOnly);
      if (request != _request) return;
      _hasAudio = source.hasAudio;
      await _engine.load(source.uri, from);
      if (request != _request) return;
      if (!_wanted) await _engine.pause();
      if (showsVideo) {
        final found = await _engine.qualities();
        if (request == _request) qualities = found;
      }
    } catch (failure) {
      if (request != _request) return;
      _onFailed(failure is ApiException ? failure : null);
    } finally {
      if (request == _request) {
        _loading = false;
        notifyListeners();
      }
    }
  }

  /// Cerca del final va cargando lo que sigue, para pasar casi sin silencio.
  Future<void> _prepareNext(Duration now) async {
    if (_repeat == Repeat.one || _sleepAtEnd || _engine.state.value.buffering) return;
    if (duration - now > _ahead) return;
    final index = _queue.neighbor(1, _repeat);
    if (index == null || index == _queue.index) return;
    final item = _library[_queue.entries[index].id];
    final audioOnly = _audioOnly;
    if (item == null || (_next?.id == item.id && _next?.audioOnly == audioOnly)) return;
    final source = _findAhead(item, audioOnly);
    _next = (id: item.id, audioOnly: audioOnly, source: source);
    final found = await source;
    if (found == null || _next?.source != source) return;
    // Con los videos alcanza con el enlace: dos a la vez es mucho para algunos teléfonos.
    if (!item.isVideo || (audioOnly && found.hasAudio)) _engine.prepare(found.uri);
  }

  Future<Found?> _findAhead(Media item, bool audioOnly) async {
    try {
      return await _sources.find(item, audioOnly: audioOnly);
    } on Object {
      return null;
    }
  }

  void _onFailed([ApiException? failure]) {
    // El enlace firmado vence: se pide otro una vez y sigue desde donde estaba.
    if (failure == null && !_retried) {
      _retried = true;
      unawaited(_load(position.value));
      return;
    }
    _wanted = false;
    error = switch (failure) {
      ApiException(isOffline: true) => 'Sin conexión, y esto no está descargado.',
      ApiException(:final message) => message,
      null => 'No pudimos reproducirlo. Probá de nuevo.',
    };
    notifyListeners();
  }

  EngineState _before = const EngineState();

  void _onEngine() {
    final state = _engine.state.value;
    final before = _before;
    _before = state;
    if (state.position != before.position || state.playing != before.playing) {
      clock.report(state.position, playing: state.playing);
    }
    if (_loading || current == null) return;

    if (state.failed && !before.failed) return _onFailed();
    if (state.completed) {
      if (!_ended) {
        _ended = true;
        unawaited(_onEnded());
      }
      return;
    }
    if (state.playing != before.playing && !state.buffering) {
      // Otra app pidió el sonido, como una llamada.
      _wanted = state.playing;
      if (!state.playing) _savePosition();
    }
    if (state.position != before.position) _onPosition(state.position);
    if (state.playing != before.playing ||
        state.buffering != before.buffering ||
        state.duration != before.duration ||
        state.size != before.size) {
      notifyListeners();
    }
  }

  void _onPosition(Duration now) {
    // Cuenta lo escuchado de verdad: adelantar no suma.
    final step = now - _lastPosition;
    if (step > Duration.zero && step < const Duration(seconds: 2)) _listened += step;
    _lastPosition = position.value = now;
    if (_listened >= _countsAfter) _count();
    unawaited(_prepareNext(now));
    if ((now - _saved).abs() >= _saveEvery) {
      _retried = false; // Ya anduvo un rato: si vuelve a fallar, reintenta.
      _savePosition();
    }
  }

  Future<void> _onEnded() async {
    _count();
    position.value = duration;
    _savePosition();
    if (_sleepAtEnd) {
      _wanted = false;
      return cancelSleep();
    }
    if (_repeat == Repeat.one || (_repeat == Repeat.all && _queue.entries.length == 1)) {
      _counted = false;
      _listened = Duration.zero;
      await seek(Duration.zero);
      return _engine.play();
    }
    if (hasNext) return next();
    _wanted = false;
    notifyListeners();
  }

  void _count() {
    final item = current;
    if (_counted || item == null) return;
    _counted = true;
    _library.addPlay(item.id);
  }

  void _savePosition() {
    final item = current;
    if (item == null || _loading || !remembersPosition(item)) return;
    _saved = position.value;
    _library.savePosition(item.id, position.value.inMilliseconds / 1000);
  }

  void _onLibrary() {
    if (_queue.current == null) return;
    // Lo que se borró de la biblioteca sale de la cola; si era lo que sonaba, se detiene.
    if (current == null) return unawaited(stop());
    _queue = _queue.keepOnly((id) => _library[id]?.isReady ?? false);
    notifyListeners();
  }

  @override
  void dispose() {
    _request++;
    _sleep?.cancel();
    _library.removeListener(_onLibrary);
    _engine.state.removeListener(_onEngine);
    _engine.dispose();
    position.dispose();
    super.dispose();
  }
}
