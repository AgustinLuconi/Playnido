import 'dart:math';

import '../models.dart';

const _longAudio = 10 * 60;

/// La música corta arranca de cero; los videos y los audios largos siguen donde quedaron.
bool remembersPosition(Media item) => item.isVideo || item.seconds >= _longAudio;

/// Dónde empezar. Si ya lo había terminado (o casi), vuelve al principio.
double startPosition(Media item) {
  if (!remembersPosition(item) || item.position < 5) return 0;
  final nearEnd = item.seconds - min(15, item.seconds * 0.05);
  return item.position > nearEnd ? 0 : item.position;
}
