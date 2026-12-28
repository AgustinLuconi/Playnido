import 'dart:async';
import 'dart:math';
import 'dart:ui' as ui;

import 'package:material_ui/material_ui.dart';

import '../rhythm.dart';
import 'bird_frames.dart';
import 'mood.dart';
import 'theme.dart';

String _file(String name, String part) => 'assets/birds/$name/$part.webp';

/// El color del ave de un id, suave, para poner detrás de ella.
Color birdTint(BuildContext context, String id, {double amount = 0.38}) =>
    Color.lerp(context.palette.lift, birdOf(id).$2, amount)!;

/// El ave de un id, quieta: de cerca, para lo chico, o entera. El mismo id da siempre la misma,
/// también en la web.
class Bird extends StatelessWidget {
  const Bird({super.key, required this.id, this.whole = false});

  final String id;
  final bool whole;

  @override
  Widget build(BuildContext context) => SizedBox.expand(
    child: Image.asset(
      _file(birdOf(id).$1, whole ? 'whole' : 'bust'),
      fit: BoxFit.contain,
      filterQuality: FilterQuality.medium,
      gaplessPlayback: true,
      excludeFromSemantics: true,
    ),
  );
}

/// El ave en grande, parada en su rama. Con cada golpe se agacha, abre el pico y levanta las alas;
/// entre un golpe y otro salta y mira para el otro lado.
class DancingBird extends StatefulWidget {
  const DancingBird({
    super.key,
    required this.id,
    required this.time,
    required this.tempo,
    this.beat,
  });

  final String id;

  /// Da una vuelta cada 30 veces [tempo].
  final Animation<double> time;

  /// Lo que tarda en ir y volver si el tema no tiene un ritmo claro.
  final Duration tempo;
  final Pulse Function()? beat;

  @override
  State<DancingBird> createState() => _DancingBirdState();
}

class _DancingBirdState extends State<DancingBird> {
  final _sheets = <String, ImageInfo>{};
  final _streams = <(ImageStream, ImageStreamListener)>[];
  String? _name;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _load();
  }

  @override
  void didUpdateWidget(DancingBird old) {
    super.didUpdateWidget(old);
    _load();
  }

  void _load() {
    final name = birdOf(widget.id).$1;
    if (name == _name) return;
    _clear();
    _name = name;
    final files = {
      'whole': _file(name, 'whole'),
      'moves': _file(name, 'moves'),
      'branch': 'assets/birds/branch.webp',
    };
    for (final MapEntry(key: part, value: file) in files.entries) {
      final stream = AssetImage(file).resolve(createLocalImageConfiguration(context));
      final listener = ImageStreamListener((image, _) {
        _sheets.remove(part)?.dispose();
        _sheets[part] = image;
        // Puede llegar en el momento, mientras se arma la pantalla.
        scheduleMicrotask(() {
          if (mounted) setState(() {});
        });
      });
      stream.addListener(listener);
      _streams.add((stream, listener));
    }
  }

  void _clear() {
    for (final (stream, listener) in _streams) {
      stream.removeListener(listener);
    }
    _streams.clear();
    for (final image in _sheets.values) {
      image.dispose();
    }
    _sheets.clear();
  }

  @override
  void dispose() {
    _clear();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final bird = CustomPaint(
      painter: _BirdPainter(
        frames: birdFrames[_name]!,
        sheets: {for (final MapEntry(:key, :value) in _sheets.entries) key: value.image},
        time: widget.time,
        tempo: widget.tempo,
        beat: widget.beat,
        still: MediaQuery.disableAnimationsOf(context),
        ink: context.palette.ink,
      ),
      child: const SizedBox.expand(),
    );
    if (MediaQuery.orientationOf(context) == Orientation.portrait) return bird;
    // Acostado, la rama se desvanece antes de llegar a los botones.
    return ShaderMask(
      blendMode: BlendMode.dstIn,
      shaderCallback: (box) => const LinearGradient(
        colors: [Color(0x00000000), Color(0xff000000), Color(0xff000000), Color(0x00000000)],
        stops: [0, 0.14, 0.86, 1],
      ).createShader(box),
      child: ClipRect(child: bird),
    );
  }
}

/// Igual que en la web (`Bird.tsx`).
class _BirdPainter extends CustomPainter {
  _BirdPainter({
    required this.frames,
    required this.sheets,
    required this.time,
    required this.tempo,
    required this.beat,
    required this.still,
    required this.ink,
  }) : super(repaint: time);

  final BirdFrames frames;
  final Map<String, ui.Image> sheets;
  final Animation<double> time;
  final Duration tempo;
  final Pulse Function()? beat;
  final bool still;
  final Color ink;

  // Cada ave se arma con partes, todas en una lámina: así ninguna se guarda dos veces.
  // Las alas tienen 12 poses; la cabeza, 17 giros; el pico, esos giros en 3 aperturas; los
  // párpados, 5.
  static const _wings = 12;
  static const _turns = 17;
  // Los píxeles que ocupa cada unidad del modelo.
  static const _pixels = 300;

  static final _paint = Paint()..filterQuality = FilterQuality.medium;

  @override
  void paint(Canvas canvas, Size size) {
    final lap = tempo.inMilliseconds / 1000;
    final now = time.value * lap * 30;
    final (:beat, :sway, :hop, :waves) = still
        ? Rhythm.still
        : this.beat?.call() ?? Rhythm.steady(now, lap / 2);
    // De la punta de la cola a la del pico: así entran las dos y queda en el medio.
    final tail = frames.wings.x - frames.wings.width / 2;
    final beak = frames.beak.x + frames.beak.width / 2;
    final unit = min(size.width / max(3.3, beak - tail + 0.3), size.height / 3.35);
    canvas
      ..save()
      ..translate(size.width / 2, size.height / 2);

    final disc = Paint()..color = const Color(0x33ffffff);
    canvas
      ..drawCircle(Offset.zero, (1.5 + 0.1 * beat) * unit, disc)
      ..drawCircle(Offset.zero, (1.15 + 0.08 * beat) * unit, disc);
    for (final (size: grown, :glow) in waves) {
      final ring = Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2.5
        ..color = ink.withValues(alpha: 0.3 * glow);
      canvas.drawCircle(Offset.zero, (1.5 + 0.7 * grown) * unit, ring);
    }

    canvas.translate(-(tail + beak) / 2 * unit, 0);
    final whole = sheets['whole'];
    final branch = sheets['branch'];
    final moves = sheets['moves'];
    if (branch == null || moves == null) {
      // Mientras se abre la lámina se ve quieta.
      if (branch != null) _put(canvas, branch, birdBranch, unit, cell: _all(branch));
      if (whole != null) _put(canvas, whole, frames.whole, unit, cell: _all(whole));
      canvas.restore();
      return;
    }
    void put(BirdPart part, [int pose = 0]) =>
        _put(canvas, moves, _frame(part), unit, cell: _cell(part, pose));
    // La rama se dobla con el golpe.
    final dip = 0.07 * beat * unit;
    canvas
      ..save()
      ..translate(0, dip + 1.4 * unit)
      ..rotate(0.006 * sway)
      ..translate(0, -1.4 * unit);
    _put(canvas, branch, birdBranch, unit, cell: _all(branch));
    put(frames.legs);
    canvas.restore();

    final squash = 0.035 * beat - 0.015 * hop;
    canvas
      ..translate(0, dip - 0.13 * hop * unit + 0.8 * unit)
      ..scale(1 + squash * 0.8, 1 - squash)
      ..translate(0, -0.8 * unit);
    put(frames.body);
    put(frames.wings, ((beat * 1.12).clamp(0, 1) * (_wings - 1)).round());

    // Al cantar levanta un poco la cabeza, desde el cuello.
    final singing = (beat * 1.2).clamp(0.0, 1.0);
    final neck = Offset(frames.neck.x, -frames.neck.y) * unit;
    canvas
      ..translate(neck.dx, neck.dy)
      ..rotate(-0.08 * singing)
      ..translate(-neck.dx, -neck.dy);
    final turn = (8 + 8.8 * sway).clamp(0, _turns - 1).round();
    put(frames.head, turn);
    put(frames.beak, (singing * 2).round() * _turns + turn);
    final blinking = !still && time.isAnimating && now % 4.3 > 4.17;
    if (blinking) put(frames.lids, (turn / 4).round());
    canvas.restore();
  }

  static Rect _all(ui.Image image) =>
      Rect.fromLTWH(0, 0, image.width.toDouble(), image.height.toDouble());

  static BirdFrame _frame(BirdPart part) =>
      (x: part.x, y: part.y, width: part.width, height: part.height);

  /// Dónde está la pose [index] de una parte en la lámina.
  static Rect _cell(BirdPart part, int index) {
    final width = (part.width * _pixels).roundToDouble();
    final height = (part.height * _pixels).roundToDouble();
    return Rect.fromLTWH(
      part.left + index % part.columns * width,
      part.top + index ~/ part.columns * height,
      width,
      height,
    );
  }

  static void _put(
    Canvas canvas,
    ui.Image image,
    BirdFrame frame,
    double unit, {
    required Rect cell,
  }) {
    final place = Rect.fromCenter(
      center: Offset(frame.x, -frame.y) * unit,
      width: frame.width * unit,
      height: frame.height * unit,
    );
    canvas.drawImageRect(image, cell, place, _paint);
  }

  @override
  bool shouldRepaint(_BirdPainter old) => true;
}
