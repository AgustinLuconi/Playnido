import 'dart:math';
import 'dart:ui';

// Cáscara y manchas de aves de Sudamérica: martineta, zorzal, inambú, tero, hornero y calandria.
const _eggs = [
  (0xff2f9c8b, 0xff1b6a60),
  (0xff9fcfc4, 0xff8a4f35),
  (0xff8d6a86, 0xff5b3a56),
  (0xffa8a065, 0xff3d3a26),
  (0xffeadfcb, 0xffb98a5c),
  (0xffa9c3d6, 0xff6d4a3a),
];

// Con qué colores se junta cada cáscara, en el mismo orden.
const _companions = [
  [(0xfff2c35b, 0xff6fb6e0), (0xfff08a6c, 0xfff6d98a), (0xffb9a2e8, 0xff7fd8a8)],
  [(0xfff4a98c, 0xfff5dc8c), (0xff8fb4ee, 0xffc9b0ec), (0xffa8d86e, 0xfff2c35b)],
  [(0xfff08aa8, 0xfff2b35b), (0xff6fb6e0, 0xffc9a0e8), (0xfff08a6c, 0xffb78ad8)],
  [(0xffe8c04a, 0xff7fc48a), (0xffe98f5a, 0xffd8c86a), (0xff6fbcb0, 0xffc4cf6a)],
  [(0xfff2a66a, 0xfff0cf7a), (0xfff0a0a0, 0xffb8d4a8), (0xffa9d0e8, 0xfff4c8a0)],
  [(0xfff0b07a, 0xff8fa8ee), (0xffc4b0ee, 0xff8fd8d0), (0xfff4d47a, 0xfff09a9a)],
];

enum Move { hamaca, salto, vaiven, latido }

/// El carácter de cada tema: sus colores, cómo se mueve y a qué velocidad. El mismo id da siempre
/// lo mismo, también en la web. La velocidad se usa si el tema no tiene un ritmo claro; si lo
/// tiene, manda la música.
class Mood {
  const Mood({required this.colors, required this.move, required this.tempo});

  factory Mood.of(String id) {
    final egg = _eggIndex(randomFor(id));
    final random = randomFor('$id/animo');
    final options = _companions[egg];
    final (second, third) = options[(random() * options.length).floor()];
    return Mood(
      colors: [Color(_eggs[egg].$1), Color(second), Color(third)],
      move: Move.values[(random() * Move.values.length).floor()],
      tempo: Duration(milliseconds: ((1.8 + random() * 1.4) * 10).round() * 100),
    );
  }

  final List<Color> colors;
  final Move move;

  /// Lo que tarda cada movimiento.
  final Duration tempo;
}

/// La cáscara y las manchas del huevo que le toca al primer número de [random].
(Color, Color) eggColors(double Function() random) {
  final (shell, speck) = _eggs[_eggIndex(random)];
  return (Color(shell), Color(speck));
}

int _eggIndex(double Function() random) => (random() * _eggs.length).floor();

/// Cuánto se inclina un huevo, en radianes.
double eggTilt(double Function() random) => (random() * 50 - 25).round() * pi / 180;

/// Números que parecen al azar y son siempre los mismos para cada id.
double Function() randomFor(String id) {
  var state = 2166136261;
  for (final char in id.codeUnits) {
    state = _multiply(state ^ char, 16777619);
  }
  return () {
    state = _multiply(state ^ (state.toUnsigned(32) >> 15), 2246822519) + 0x6d2b79f5;
    state = state.toSigned(32);
    return (state ^ (state.toUnsigned(32) >> 13)).toUnsigned(32) / 4294967296;
  };
}

/// Multiplica como enteros de 32 bits, igual que `Math.imul`.
int _multiply(int a, int b) => (a * b).toSigned(32);
