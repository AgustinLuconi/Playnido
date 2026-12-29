import 'dart:io';
import 'dart:math';

import 'package:material_ui/material_ui.dart';

import '../covers.dart';
import '../models.dart';
import 'bird.dart';

/// La tapa. Los temas que no tienen muestran su ave sobre su color.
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
          waiting: ColoredBox(color: birdTint(context, item.id)),
          builder: (context, file) => file == null
              ? _TintedBird(id: item.id)
              : Image.file(
                  file,
                  fit: BoxFit.cover,
                  width: box.maxWidth,
                  height: box.maxHeight,
                  cacheWidth: max(1, width),
                  gaplessPlayback: true,
                  excludeFromSemantics: true,
                  errorBuilder: (_, _, _) => _TintedBird(id: item.id),
                ),
        );
      },
    ),
  );
}

/// Arma algo con el archivo de la tapa, o con `null` si no tiene. Mientras llega muestra [waiting].
class WithCover extends StatelessWidget {
  const WithCover({
    super.key,
    required this.item,
    required this.covers,
    required this.builder,
    this.waiting = const SizedBox.expand(),
  });

  final Media item;
  final Covers covers;
  final Widget Function(BuildContext context, File? file) builder;
  final Widget waiting;

  @override
  Widget build(BuildContext context) {
    final ready = covers.ready(item);
    if (ready != null || covers.missing(item)) return builder(context, ready);
    return FutureBuilder(
      future: covers.get(item),
      builder: (context, found) =>
          found.connectionState == ConnectionState.done ? builder(context, found.data) : waiting,
    );
  }
}

class _TintedBird extends StatelessWidget {
  const _TintedBird({required this.id});

  final String id;

  @override
  Widget build(BuildContext context) => ColoredBox(
    color: birdTint(context, id),
    child: LayoutBuilder(
      // En lo apaisado, como las fichas de los videos, entra entera.
      builder: (context, box) => Bird(id: id, whole: box.maxWidth > box.maxHeight * 1.3),
    ),
  );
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

  static Path _eggPath() => Path()
    ..moveTo(32, 6)
    ..cubicTo(42.5, 6, 50, 21.5, 50, 34)
    ..arcToPoint(const Offset(14, 34), radius: const Radius.circular(18))
    ..cubicTo(14, 21.5, 21.5, 6, 32, 6)
    ..close();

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
