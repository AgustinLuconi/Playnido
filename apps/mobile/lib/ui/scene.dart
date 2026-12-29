import 'dart:async';
import 'dart:io';
import 'dart:math';

import 'package:material_ui/material_ui.dart';

import '../covers.dart';
import '../models.dart';
import '../rhythm.dart';
import 'bird.dart';
import 'cover.dart';
import 'mood.dart';
import 'theme.dart';

/// Dice cómo se siente la música en este instante.
typedef Beat = Pulse Function();

/// Un reloj que da vueltas mientras algo suena. En pausa, o si en Android se apagaron las
/// animaciones, se queda donde está.
class Clock extends StatefulWidget {
  const Clock({super.key, required this.lap, required this.moving, required this.builder});

  final Duration lap;
  final bool moving;
  final Widget Function(BuildContext context, Animation<double> time) builder;

  @override
  State<Clock> createState() => _ClockState();
}

class _ClockState extends State<Clock> with SingleTickerProviderStateMixin {
  late final _time = AnimationController(vsync: this, duration: widget.lap);

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _update();
  }

  @override
  void didUpdateWidget(Clock old) {
    super.didUpdateWidget(old);
    if (old.lap != widget.lap) {
      _time
        ..stop()
        ..duration = widget.lap;
    }
    _update();
  }

  void _update() {
    if (widget.moving && !MediaQuery.disableAnimationsOf(context)) {
      if (!_time.isAnimating) unawaited(_time.repeat());
    } else {
      _time.stop();
    }
  }

  @override
  void dispose() {
    _time.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.builder(context, _time);
}

/// El fondo de lo que suena: los colores de su tapa o de su ánimo, que se mezclan de a poco.
class SongScene extends StatelessWidget {
  const SongScene({
    super.key,
    required this.item,
    required this.covers,
    required this.moving,
    required this.child,
    this.beat,
  });

  final Media item;
  final Covers covers;
  final bool moving;
  final Widget child;
  final Beat? beat;

  @override
  Widget build(BuildContext context) => Stack(
    fit: StackFit.expand,
    children: [
      AnimatedSwitcher(
        duration: const Duration(milliseconds: 600),
        child: SizedBox.expand(
          key: ValueKey(item.id),
          child: RepaintBoundary(
            child: Clock(
              lap: const Duration(seconds: 60),
              moving: moving,
              builder: (context, time) => WithCover(
                item: item,
                covers: covers,
                waiting: ColoredBox(color: birdTint(context, item.id, amount: 0.6)),
                builder: (context, file) => file == null
                    ? CustomPaint(painter: _Lights(context, Mood.of(item.id), time, beat))
                    : _CoverLights(file: file, time: time, beat: beat),
              ),
            ),
          ),
        ),
      ),
      RepaintBoundary(child: child),
    ],
  );
}

class _Lights extends CustomPainter {
  _Lights(BuildContext context, this.mood, this.time, this.beat)
    : lift = context.palette.lift,
      strength = Theme.of(context).brightness == Brightness.dark ? 0.42 : 0.6,
      super(repaint: time);

  final Mood mood;
  final Animation<double> time;
  final Beat? beat;
  final Color lift;
  final double strength;

  @override
  void paint(Canvas canvas, Size size) {
    Color soften(Color color) => Color.lerp(lift, color, strength)!;
    final [first, second, third] = mood.colors.map(soften).toList();
    canvas
      ..clipRect(Offset.zero & size)
      ..drawColor(first, BlendMode.src);
    final grown = 1 + 0.12 * (beat?.call().beat ?? 0);
    void light(Color color, Offset from, double radius, double laps, double phase) {
      final angle = (time.value * laps + phase) * 2 * pi;
      final center = Offset(
        size.width * (from.dx + 0.28 * sin(angle)),
        size.height * (from.dy + 0.16 * cos(angle)),
      );
      final circle = Rect.fromCircle(center: center, radius: size.longestSide * radius * grown);
      final glow = RadialGradient(colors: [color, color.withValues(alpha: 0)]);
      canvas.drawRect(Offset.zero & size, Paint()..shader = glow.createShader(circle));
    }

    light(second, const Offset(0.1, 0.15), 0.6, 3, 0);
    light(third, const Offset(0.9, 0.85), 0.62, 2, 0.4);
    light(first, const Offset(0.5, 0.5), 0.3, 4, 0.7);
  }

  @override
  bool shouldRepaint(_Lights old) =>
      old.mood.colors != mood.colors || old.lift != lift || old.time != time || old.beat != beat;
}

/// Dos copias diminutas de la tapa, muy agrandadas, que giran despacio para lados distintos.
/// Quedan desenfocadas sin gastar en un filtro.
class _CoverLights extends StatelessWidget {
  const _CoverLights({required this.file, required this.time, required this.beat});

  final File file;
  final Animation<double> time;
  final Beat? beat;

  @override
  Widget build(BuildContext context) => ColoredBox(
    color: context.palette.shell,
    child: Opacity(
      opacity: 0.4,
      child: LayoutBuilder(
        builder: (context, box) {
          final side = box.biggest.longestSide;
          return ClipRect(
            child: Stack(
              fit: StackFit.expand,
              children: [
                // Las dos tapan todo aunque giren: así no se les ve el borde.
                _turning(side * 1.9, 1),
                Opacity(opacity: 0.5, child: _turning(side * 1.45, -2)),
              ],
            ),
          );
        },
      ),
    ),
  );

  Widget _turning(double side, double laps) => OverflowBox(
    minWidth: 0,
    minHeight: 0,
    maxWidth: side,
    maxHeight: side,
    child: AnimatedBuilder(
      animation: time,
      builder: (context, child) => Transform.rotate(
        angle: time.value * laps * 2 * pi,
        child: Transform.scale(scale: 1 + 0.08 * (beat?.call().beat ?? 0), child: child),
      ),
      child: Image.file(
        file,
        width: side,
        height: side,
        fit: BoxFit.cover,
        cacheWidth: 12,
        filterQuality: FilterQuality.high,
        gaplessPlayback: true,
        excludeFromSemantics: true,
        errorBuilder: (_, _, _) => const SizedBox.shrink(),
      ),
    ),
  );
}

/// Cuánto se corre, cuántos grados gira, y cuánto se ensancha y se estira.
typedef _Pose = (Offset, double, double, double);

/// La tapa en grande, con el movimiento de cada tema y ondas que salen de ella. Si no tiene, su
/// ave.
class DancingCover extends StatelessWidget {
  const DancingCover({
    super.key,
    required this.item,
    required this.covers,
    required this.moving,
    this.beat,
  });

  final Media item;
  final Covers covers;
  final bool moving;

  /// Si el tema tiene un ritmo claro, se mueve con cada golpe.
  final Beat? beat;

  @override
  Widget build(BuildContext context) {
    final mood = Mood.of(item.id);
    final calm = mood.move == Move.vaiven ? 3 : 2;
    return AnimatedSwitcher(
      duration: const Duration(milliseconds: 450),
      transitionBuilder: (child, animation) => ScaleTransition(
        scale: animation
            .drive(CurveTween(curve: Curves.easeOutBack))
            .drive(Tween(begin: 0.9, end: 1)),
        child: FadeTransition(opacity: animation, child: child),
      ),
      child: WithCover(
        key: ValueKey(item.id),
        item: item,
        covers: covers,
        builder: (context, file) {
          if (file == null) {
            return Clock(
              // Una vuelta larga y con golpes enteros: así no salta al volver a empezar.
              lap: mood.tempo * 30,
              moving: moving,
              builder: (context, time) =>
                  DancingBird(id: item.id, time: time, tempo: mood.tempo, beat: beat),
            );
          }
          return Stack(
            fit: StackFit.expand,
            clipBehavior: Clip.none,
            children: [
              Clock(
                lap: mood.tempo * 2,
                moving: moving,
                builder: (context, time) =>
                    CustomPaint(painter: _Waves(time, beat, context.palette.ink)),
              ),
              Clock(
                lap: mood.tempo * (calm / 2),
                moving: moving,
                builder: (context, time) => AnimatedBuilder(
                  animation: time,
                  builder: (context, child) {
                    final pulse = beat?.call();
                    final pose = pulse == null
                        ? _alone(mood.move, time.value)
                        : _dancing(mood.move, pulse);
                    return _posed(pose, child!);
                  },
                  child: RepaintBoundary(
                    child: Center(
                      child: AspectRatio(
                        aspectRatio: 1,
                        child: Cover(item: item, covers: covers, radius: 18),
                      ),
                    ),
                  ),
                ),
              ),
            ],
          );
        },
      ),
    );
  }

  // Cuánto se mueve: una tapa cuadrada, si se mueve mucho, marea.
  static const _much = 0.3;

  /// Con cada golpe de la música.
  static _Pose _dancing(Move move, Pulse pulse) {
    final sway = pulse.sway * _much;
    final beat = pulse.beat * _much;
    return switch (move) {
      Move.hamaca => (Offset.zero, 7 * sway, 1.0, 1.0),
      Move.salto => (Offset(0, -0.1 * pulse.hop * _much), 0.0, 1 + 0.06 * beat, 1 - 0.06 * beat),
      Move.vaiven => (Offset(0.09 * sway, 0), 14 * sway, 1.0, 1.0),
      Move.latido => (Offset.zero, 0.0, 1 + 0.1 * beat, 1 + 0.1 * beat),
    };
  }

  /// Con la velocidad propia del tema.
  static _Pose _alone(Move move, double time) {
    final swing = sin(time * 2 * pi) * _much;
    final jump = sin(time * pi) * _much;
    final squash = (1 - 2 * sin(time * pi)) * 0.04 * _much;
    final beat = (_bump(time, 0.15) * 0.07 + _bump(time, 0.42) * 0.04) * _much;
    return switch (move) {
      Move.hamaca => (Offset.zero, -7 * swing, 1.0, 1.0),
      Move.salto => (Offset(0, -0.09 * jump), 0.0, 1 + squash, 1 - squash),
      Move.vaiven => (Offset(-0.09 * swing, 0), -14 * swing, 1.0, 1.0),
      Move.latido => (Offset.zero, 0.0, 1 + beat, 1 + beat),
    };
  }

  static Widget _posed(_Pose pose, Widget child) {
    final (shift, angle, wide, tall) = pose;
    const base = Alignment(0, 0.7);
    return FractionalTranslation(
      translation: shift,
      child: Transform.rotate(
        angle: angle * pi / 180,
        alignment: base,
        child: Transform.scale(scaleX: wide, scaleY: tall, alignment: base, child: child),
      ),
    );
  }

  /// Sube y baja una vez alrededor de [center].
  static double _bump(double time, double center) {
    final distance = (time - center).abs() / 0.15;
    return distance >= 1 ? 0 : (1 + cos(distance * pi)) / 2;
  }
}

/// Contornos de la tapa que se agrandan y se apagan.
class _Waves extends CustomPainter {
  _Waves(this.time, this.beat, this.color) : super(repaint: time);

  final Animation<double> time;
  final Beat? beat;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final side = size.shortestSide;
    final middle = size.center(Offset.zero);
    final waves =
        beat?.call().waves ??
        [
          for (final delay in const [0.0, 0.5])
            (size: (time.value + delay) % 1, glow: 0.7 * (1 - (time.value + delay) % 1)),
        ];
    for (final (:size, :glow) in waves) {
      final grown = 0.96 + 0.5 * Curves.easeOut.transform(size);
      final paint = Paint()
        ..style = PaintingStyle.stroke
        ..color = color.withValues(alpha: 0.42 * glow);
      canvas
        ..save()
        ..translate(middle.dx, middle.dy)
        ..scale(grown);
      paint.strokeWidth = 3 / grown;
      final frame = Rect.fromCenter(center: Offset.zero, width: side, height: side);
      canvas.drawRRect(RRect.fromRectAndRadius(frame, const Radius.circular(18)), paint);
      canvas.restore();
    }
  }

  @override
  bool shouldRepaint(_Waves old) => old.time != time || old.beat != beat || old.color != color;
}

/// Tres barritas que suben y bajan sobre la tapa de lo que está sonando.
class PlayingBars extends StatelessWidget {
  const PlayingBars({super.key, required this.id, required this.moving});

  final String id;
  final bool moving;

  @override
  Widget build(BuildContext context) => ColoredBox(
    color: const Color(0x73000000),
    child: Center(
      child: Clock(
        lap: Mood.of(id).tempo * 2,
        moving: moving,
        builder: (context, time) => CustomPaint(size: const Size(18, 20), painter: _Bars(time)),
      ),
    ),
  );
}

class _Bars extends CustomPainter {
  _Bars(this.time) : super(repaint: time);

  final Animation<double> time;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()..color = Colors.white;
    for (final (index, laps) in const [3, 5, 4].indexed) {
      final height = size.height * (0.62 + 0.38 * sin((time.value * laps + index * 0.3) * 2 * pi));
      final bar = Rect.fromLTRB(index * 7, size.height - height, index * 7 + 4, size.height);
      canvas.drawRRect(RRect.fromRectAndRadius(bar, const Radius.circular(2)), paint);
    }
  }

  @override
  bool shouldRepaint(_Bars old) => old.time != time;
}
