import 'dart:ui';

// Aves de Sudamérica, con un color que las hace resaltar y los que se juntan con él. Son las mismas
// que en la web (`bird.ts` y `mood.ts`).
const _birds = [
  (
    'cardenal',
    0xff7fc8b8,
    [(0xfff2c35b, 0xff6fb6e0), (0xfff08a6c, 0xfff6d98a), (0xffb9a2e8, 0xffa8d86e)],
  ),
  (
    'hornero',
    0xff8fbce8,
    [(0xfff4a98c, 0xfff5dc8c), (0xff7fd8c0, 0xffc9b0ec), (0xfff0b07a, 0xffa8d86e)],
  ),
  (
    'benteveo',
    0xffb3a2e6,
    [(0xfff08aa8, 0xfff2b35b), (0xff6fb6e0, 0xfff4d47a), (0xff8fd8d0, 0xfff09a9a)],
  ),
  (
    'naranjero',
    0xfff2cf6b,
    [(0xff7fc48a, 0xff6fb6e0), (0xfff08a6c, 0xffc4b0ee), (0xff6fbcb0, 0xfff0a0a0)],
  ),
  (
    'calandria',
    0xfff0a58c,
    [(0xfff0cf7a, 0xff8fb4ee), (0xffb8d4a8, 0xffc9a0e8), (0xff6fbcb0, 0xfff4d47a)],
  ),
  (
    'tucan',
    0xffa6d46e,
    [(0xfff2c35b, 0xff7fd8c0), (0xff8fb4ee, 0xfff4c8a0), (0xfff0a0a0, 0xff6fbcb0)],
  ),
  (
    'colibri',
    0xfff4a3b5,
    [(0xfff4d47a, 0xffa9d0e8), (0xffc4b0ee, 0xff8fd8d0), (0xfff2a66a, 0xffb9a2e8)],
  ),
  (
    'lechucita',
    0xff7f8fd0,
    [(0xfff0b07a, 0xffc4b0ee), (0xff7fd8c0, 0xfff4d47a), (0xfff08aa8, 0xff8fd8d0)],
  ),
];

enum Move { hamaca, salto, vaiven, latido }

/// El carácter de cada tema: sus colores, cómo se mueve y a qué velocidad. El mismo id da siempre
/// lo mismo, también en la web. La velocidad se usa si el tema no tiene un ritmo claro; si lo
/// tiene, manda la música.
class Mood {
  const Mood({required this.colors, required this.move, required this.tempo});

  factory Mood.of(String id) {
    final (_, color, options) = _birdOf(id);
    final random = randomFor('$id/animo');
    final (second, third) = options[(random() * options.length).floor()];
    return Mood(
      colors: [Color(color), Color(second), Color(third)],
      move: Move.values[(random() * Move.values.length).floor()],
      tempo: Duration(milliseconds: ((1.8 + random() * 1.4) * 10).round() * 100),
    );
  }

  final List<Color> colors;
  final Move move;

  /// Lo que tarda cada movimiento.
  final Duration tempo;
}

/// El nombre y el color del ave de [id]. El mismo id da siempre la misma, también en la web.
(String, Color) birdOf(String id) {
  final (name, color, _) = _birdOf(id);
  return (name, Color(color));
}

(String, int, List<(int, int)>) _birdOf(String id) =>
    _birds[(randomFor(id)() * _birds.length).floor()];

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
