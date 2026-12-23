import 'dart:io';
import 'dart:math';

import 'package:material_ui/material_ui.dart';

import '../covers.dart';
import '../models.dart';

/// La tapa, o un huevo distinto para cada tema que no tiene.
class Cover extends StatelessWidget {
  const Cover({super.key, required this.item, required this.covers, this.radius = 6});

  final Media item;
  final Covers covers;
  final double radius;

  @override
  Widget build(BuildContext context) => ClipRRect(
    borderRadius: BorderRadius.circular(radius),
    child: LayoutBuilder(
      builder: (context, box) {
        final width = (box.maxWidth * MediaQuery.devicePixelRatioOf(context)).round();
        Widget show(File? file) => file == null
            ? Egg(id: item.id)
            : Image.file(
                file,
                fit: BoxFit.cover,
                width: box.maxWidth,
                height: box.maxHeight,
                cacheWidth: max(1, width),
                gaplessPlayback: true,
                excludeFromSemantics: true,
                errorBuilder: (_, _, _) => Egg(id: item.id),
              );
        final ready = covers.ready(item);
        if (ready != null || item.coverUrl == null) return show(ready);
        return FutureBuilder(
          future: covers.get(item),
          builder: (context, found) => show(found.data),
        );
      },
    ),
  );
}

// Cáscara y manchas de aves de Sudamérica: martineta, zorzal, inambú, tero, hornero y calandria.
const _eggs = [
  (0xff2f9c8b, 0xff1b6a60),
  (0xff9fcfc4, 0xff8a4f35),
  (0xff8d6a86, 0xff5b3a56),
  (0xffa8a065, 0xff3d3a26),
  (0xffeadfcb, 0xffb98a5c),
  (0xffa9c3d6, 0xff6d4a3a),
];

/// El mismo id da siempre el mismo huevo, también en la web.
class Egg extends StatelessWidget {
  const Egg({super.key, required this.id});

  final String id;

  @override
  Widget build(BuildContext context) =>
      CustomPaint(painter: _EggPainter(id), child: const SizedBox.expand());
}

class _EggPainter extends CustomPainter {
  const _EggPainter(this.id);

  final String id;

  @override
  void paint(Canvas canvas, Size size) {
    var state = 2166136261;
    for (final char in id.codeUnits) {
      state = _multiply(state ^ char, 16777619);
    }
    double random() {
      state = _multiply(state ^ (state.toUnsigned(32) >> 15), 2246822519) + 0x6d2b79f5;
      state = state.toSigned(32);
      return (state ^ (state.toUnsigned(32) >> 13)).toUnsigned(32) / 4294967296;
    }

    final (shell, speck) = _eggs[(random() * _eggs.length).floor()];
    final tilt = (random() * 50 - 25).round() * pi / 180;
    final side = size.shortestSide;
    canvas
      ..save()
      ..translate((size.width - side) / 2, (size.height - side) / 2)
      ..scale(side / 64)
      ..translate(32, 32)
      ..rotate(tilt)
      ..translate(-32, -32);
    final egg = Path()
      ..moveTo(32, 6)
      ..cubicTo(42.5, 6, 50, 21.5, 50, 34)
      ..arcToPoint(const Offset(14, 34), radius: const Radius.circular(18))
      ..cubicTo(14, 21.5, 21.5, 6, 32, 6)
      ..close();
    canvas
      ..drawPath(egg, Paint()..color = Color(shell))
      ..clipPath(egg);
    final paint = Paint()..color = Color(speck).withValues(alpha: 0.75);
    for (var i = 0; i < 22; i++) {
      final x = 12 + random() * 40;
      // Las manchas se juntan en la parte ancha, como en los huevos de verdad.
      final y = 8 + sqrt(random()) * 48;
      canvas.drawCircle(Offset(x, y), 0.7 + pow(random(), 2) * 3.4, paint);
    }
    canvas.restore();
  }

  /// Multiplica como enteros de 32 bits, igual que `Math.imul`.
  static int _multiply(int a, int b) => (a * b).toSigned(32);

  @override
  bool shouldRepaint(_EggPainter old) => old.id != id;
}
