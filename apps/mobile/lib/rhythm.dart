import 'dart:io';
import 'dart:math';

import 'api.dart';
import 'files.dart';
import 'models.dart';

/// Cómo se siente la música en un momento. Todo va de 0 a 1, salvo [sway].
typedef Pulse = ({
  /// Salta con cada golpe y se apaga enseguida.
  double beat,

  /// Va de -1 a 1: llega a un lado justo en un golpe y al otro lado en el siguiente.
  double sway,

  /// Un salto que despega en un golpe y aterriza en el siguiente.
  double hop,

  /// Las ondas del último golpe y del anterior: cuánto crecieron y cuánto se ven.
  List<({double size, double glow})> waves,
});

/// Los golpes de un tema, que el servidor busca al convertirlo.
class Rhythm {
  const Rhythm({required this.beats, required this.force});

  factory Rhythm.fromJson(Map<String, dynamic> json) => Rhythm(
    beats: [for (final beat in json['beats'] as List) (beat as num).toDouble()],
    force: [for (final force in json['force'] as List) (force as num).toInt()],
  );

  /// En qué segundo cae cada uno.
  final List<double> beats;

  /// Cuánto suena cada uno, de 0 a 9.
  final List<int> force;

  Map<String, dynamic> toJson() => {'beats': beats, 'force': force};

  /// Sin moverse.
  static const Pulse still = (
    beat: 0.0,
    sway: 0.0,
    hop: 0.0,
    waves: [(size: 0.0, glow: 0.0), (size: 0.0, glow: 0.0)],
  );

  // Si el próximo golpe tarda más que esto, hubo un silencio: no se lo espera moviéndose.
  static const _longest = 1.2;
  static const _fade = 0.4;

  /// Igual que en la web (`rhythm.ts`).
  Pulse pulseAt(double time) {
    final last = _lastBefore(time);
    if (last < 0) return still;
    final start = beats[last];
    final next = last + 1 < beats.length ? beats[last + 1] : start + _longest / 2;
    final gap = min(_longest, next - start);
    final elapsed = time - start;
    final phase = min(1.0, elapsed / gap);
    final from = _strength(last);
    final to = _strength(last + 1);
    final calm = max(0.0, 1 - max(0.0, elapsed - gap) / _fade);
    final amount = (from + (to - from) * phase) * calm;
    ({double size, double glow}) wave(int at) {
      final size = at < 0 ? 1.0 : min(1.0, (time - beats[at]) / (gap * 2));
      return (size: size, glow: _strength(at) * (1 - size));
    }

    return (
      beat: from * exp(-4 * elapsed / gap),
      sway: amount * cos(pi * phase) * (last.isOdd ? -1 : 1),
      hop: amount * sin(pi * phase),
      waves: [wave(last), wave(last - 1)],
    );
  }

  /// Un vaivén parejo, para lo que no tiene un ritmo claro. [gap] es lo que tarda cada golpe.
  static Pulse steady(double time, double gap) {
    final even = (time / gap / 2).floor() * 2;
    return Rhythm(
      beats: [for (var at = 0; at < 3; at++) (even + at) * gap],
      force: const [5, 5, 5],
    ).pulseAt(time);
  }

  double _strength(int at) => at < 0 || at >= force.length ? 0 : force[at] / 9;

  /// El último golpe que ya sonó, o -1.
  int _lastBefore(double time) {
    var low = 0;
    var high = beats.length;
    while (low < high) {
      final middle = (low + high) >> 1;
      if (beats[middle] <= time) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    return low - 1;
  }
}

/// El ritmo de cada tema. No cambia nunca, así que se pide una sola vez y queda en el teléfono.
class Rhythms {
  Rhythms(this._api, this._folder);

  final Api _api;
  final Directory _folder;
  final _known = <String, Rhythm>{};

  /// Null si el tema no tiene un ritmo claro o no se pudo saber.
  Future<Rhythm?> get(Media item) async {
    if (!item.hasRhythm) return null;
    if (_known[item.id] case final known?) return known;
    final file = File('${_folder.path}/${item.id}.json');
    try {
      final saved = await readJson(file);
      if (saved is Map<String, dynamic>) return _known[item.id] = Rhythm.fromJson(saved);
      final found = await _api.rhythm(item.id);
      _known[item.id] = found;
      await writeJson(file, found.toJson());
      return found;
    } on ApiException {
      return null;
    }
  }
}

/// La posición exacta de lo que suena. Android la avisa pocas veces por segundo: entre un aviso y
/// otro se sigue contando, y las diferencias chicas se corrigen de a poco para que no salte.
class SmoothClock {
  SmoothClock({Duration Function()? elapsed}) : _elapsed = elapsed ?? _watch();

  static Duration Function() _watch() {
    final watch = Stopwatch()..start();
    return () => watch.elapsed;
  }

  final Duration Function() _elapsed;
  double _base = 0;
  double _since = 0;
  bool _running = false;

  double get _time => _elapsed().inMicroseconds / 1e6;

  /// En segundos.
  double get now => _running ? _base + _time - _since : _base;

  void report(Duration position, {required bool playing}) {
    final seconds = position.inMicroseconds / 1e6;
    final expected = now;
    final off = seconds - expected;
    _base = _running && playing && off.abs() < 0.25 ? expected + off * 0.2 : seconds;
    _since = _time;
    _running = playing;
  }
}
