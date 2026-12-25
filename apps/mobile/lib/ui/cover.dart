import 'dart:io';
import 'dart:math';

import 'package:material_ui/material_ui.dart';

import '../covers.dart';
import '../models.dart';
import 'mood.dart';
import 'theme.dart';

/// La tapa, o un huevo distinto sobre su color para cada tema que no tiene.
class Cover extends StatelessWidget {
  const Cover({super.key, required this.item, required this.covers, this.radius = 8});

  final Media item;
  final Covers covers;
  final double radius;

  @override
  Widget build(BuildContext context) => ClipRRect(
    borderRadius: BorderRadius.circular(radius),
    child: LayoutBuilder(
      builder: (context, box) {
        final width = (box.maxWidth * MediaQuery.devicePixelRatioOf(context)).round();
        return WithCover(
          item: item,
          covers: covers,
          builder: (context, file) => file == null
              ? _TintedEgg(id: item.id)
              : Image.file(
                  file,
                  fit: BoxFit.cover,
                  width: box.maxWidth,
                  height: box.maxHeight,
                  cacheWidth: max(1, width),
                  gaplessPlayback: true,
                  excludeFromSemantics: true,
                  errorBuilder: (_, _, _) => _TintedEgg(id: item.id),
                ),
        );
      },
    ),
  );
}

/// Arma algo con el archivo de la tapa, o con `null` si no tiene o todavía no llegó.
class WithCover extends StatelessWidget {
  const WithCover({super.key, required this.item, required this.covers, required this.builder});

  final Media item;
  final Covers covers;
  final Widget Function(BuildContext context, File? file) builder;

  @override
  Widget build(BuildContext context) {
    final ready = covers.ready(item);
    if (ready != null || item.coverUrl == null) return builder(context, ready);
    return FutureBuilder(
      future: covers.get(item),
      builder: (context, found) => builder(context, found.data),
    );
  }
}

class _TintedEgg extends StatelessWidget {
  const _TintedEgg({required this.id});

  final String id;

  @override
  Widget build(BuildContext context) => ColoredBox(
    color: eggTint(context, id),
    child: FractionallySizedBox(widthFactor: 0.78, heightFactor: 0.78, child: Egg(id: id)),
  );
}

/// El color de un huevo, suave, para poner detrás de él.
Color eggTint(BuildContext context, String id, {double amount = 0.38}) =>
    Color.lerp(context.palette.lift, eggColors(randomFor(id)).$1, amount)!;

/// El contorno del huevo de [id], inclinado y con el centro en cero. Mide 64 de lado.
Path eggOutline(String id) {
  final random = randomFor(id);
  eggColors(random);
  final turn = Matrix4.rotationZ(eggTilt(random));
  return _eggPath().shift(const Offset(-32, -32)).transform(turn.storage);
}

Path _eggPath() => Path()
  ..moveTo(32, 6)
  ..cubicTo(42.5, 6, 50, 21.5, 50, 34)
  ..arcToPoint(const Offset(14, 34), radius: const Radius.circular(18))
  ..cubicTo(14, 21.5, 21.5, 6, 32, 6)
  ..close();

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
    final random = randomFor(id);
    final (shell, speck) = eggColors(random);
    final tilt = eggTilt(random);
    final side = size.shortestSide;
    canvas
      ..save()
      ..translate((size.width - side) / 2, (size.height - side) / 2)
      ..scale(side / 64)
      ..translate(32, 32)
      ..rotate(tilt)
      ..translate(-32, -32);
    final egg = _eggPath();
    canvas
      ..drawPath(egg, Paint()..color = shell)
      ..clipPath(egg);
    final paint = Paint()..color = speck.withValues(alpha: 0.75);
    for (var i = 0; i < 22; i++) {
      final x = 12 + random() * 40;
      // Las manchas se juntan en la parte ancha, como en los huevos de verdad.
      final y = 8 + sqrt(random()) * 48;
      canvas.drawCircle(Offset(x, y), 0.7 + pow(random(), 2) * 3.4, paint);
    }
    canvas.restore();
  }

  @override
  bool shouldRepaint(_EggPainter old) => old.id != id;
}

/// El ícono de la app, para acompañar el nombre.
class Logo extends StatelessWidget {
  const Logo({super.key, this.size = 32});

  final double size;

  @override
  Widget build(BuildContext context) =>
      CustomPaint(size: Size.square(size), painter: const _LogoPainter());
}

class _LogoPainter extends CustomPainter {
  const _LogoPainter();

  static const _dark = Color(0xff12302c);

  @override
  void paint(Canvas canvas, Size size) {
    final play = Path()
      ..moveTo(27, 23)
      ..lineTo(43, 34)
      ..lineTo(27, 45)
      ..close();
    canvas
      ..scale(size.width / 64)
      ..drawRRect(
        RRect.fromRectAndRadius(const Rect.fromLTWH(0, 0, 64, 64), const Radius.circular(16)),
        Paint()..color = _dark,
      )
      ..drawPath(_eggPath(), Paint()..color = const Color(0xff7fd0c1))
      ..drawPath(play, Paint()..color = _dark);
  }

  @override
  bool shouldRepaint(_LogoPainter old) => false;
}
