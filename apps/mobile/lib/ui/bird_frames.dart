/// El centro y el tamaño de un dibujo, en la medida del modelo.
typedef BirdFrame = ({double x, double y, double width, double height});

/// Lo mismo para una parte del ave, y en la lámina: dónde empieza y cuántas poses hay por renglón.
typedef BirdPart = ({
  double x,
  double y,
  double width,
  double height,
  int left,
  int top,
  int columns,
});
typedef BirdFrames = ({
  BirdFrame whole,
  ({double x, double y}) neck,
  BirdPart body,
  BirdPart legs,
  BirdPart lids,
  BirdPart wings,
  BirdPart head,
  BirdPart beak,
});

/// La rama, la misma para todas.
const BirdFrame birdBranch = (x: 0, y: -1.35, width: 9.2, height: 1.7);

/// Dónde va cada parte de `assets/birds`. Los mismos valores están en la web (`frames.json`).
const Map<String, BirdFrames> birdFrames = {
  'cardenal': (
    whole: (x: -0.3375, y: -0.1625, width: 2.66, height: 2.66),
    neck: (x: 0.3401, y: 0.4024),
    body: (x: -0.125, y: -0.225, width: 1.8867, height: 1.8333, left: 0, top: 0, columns: 1),
    legs: (x: 0.0875, y: -0.9125, width: 0.8267, height: 1.28, left: 566, top: 0, columns: 1),
    lids: (x: 0.5, y: 0.6, width: 0.5333, height: 0.2333, left: 814, top: 0, columns: 5),
    wings: (x: -0.75, y: -0.3875, width: 1.88, height: 1.06, left: 0, top: 550, columns: 4),
    head: (x: 0.375, y: 0.7125, width: 0.9867, height: 0.96, left: 0, top: 1504, columns: 9),
    beak: (x: 0.7875, y: 0.5, width: 0.6067, height: 0.38, left: 0, top: 2080, columns: 14),
  ),
  'hornero': (
    whole: (x: -0.2, y: -0.275, width: 2.5333, height: 2.5333),
    neck: (x: 0.3401, y: 0.4024),
    body: (x: -0.125, y: -0.225, width: 1.8867, height: 1.8333, left: 0, top: 0, columns: 1),
    legs: (x: 0.0875, y: -0.9125, width: 0.8267, height: 1.28, left: 566, top: 0, columns: 1),
    lids: (x: 0.5, y: 0.6, width: 0.5333, height: 0.2333, left: 814, top: 0, columns: 5),
    wings: (x: -0.6625, y: -0.3625, width: 1.7067, height: 1.0067, left: 0, top: 550, columns: 4),
    head: (x: 0.375, y: 0.6, width: 0.9867, height: 0.6867, left: 0, top: 1456, columns: 7),
    beak: (x: 0.825, y: 0.45, width: 0.68, height: 0.3867, left: 0, top: 2074, columns: 11),
  ),
  'benteveo': (
    whole: (x: -0.2875, y: -0.275, width: 2.76, height: 2.76),
    neck: (x: 0.3401, y: 0.4024),
    body: (x: -0.125, y: -0.225, width: 1.8867, height: 1.8333, left: 0, top: 0, columns: 1),
    legs: (x: 0.0875, y: -0.9125, width: 0.8267, height: 1.28, left: 566, top: 0, columns: 1),
    lids: (x: 0.5, y: 0.6, width: 0.5333, height: 0.2333, left: 814, top: 0, columns: 5),
    wings: (x: -0.75, y: -0.3875, width: 1.88, height: 1.06, left: 0, top: 550, columns: 4),
    head: (x: 0.375, y: 0.5875, width: 0.9867, height: 0.7067, left: 0, top: 1504, columns: 9),
    beak: (x: 0.8375, y: 0.4625, width: 0.7067, height: 0.46, left: 0, top: 1928, columns: 12),
  ),
  'naranjero': (
    whole: (x: -0.35, y: -0.275, width: 2.6333, height: 2.6333),
    neck: (x: 0.3401, y: 0.4024),
    body: (x: -0.125, y: -0.225, width: 1.8867, height: 1.8333, left: 0, top: 0, columns: 1),
    legs: (x: 0.0875, y: -0.9125, width: 0.8267, height: 1.28, left: 566, top: 0, columns: 1),
    lids: (x: 0.5, y: 0.6, width: 0.5333, height: 0.2333, left: 814, top: 0, columns: 5),
    wings: (x: -0.75, y: -0.3875, width: 1.88, height: 1.06, left: 0, top: 550, columns: 4),
    head: (x: 0.375, y: 0.5875, width: 0.9867, height: 0.7067, left: 0, top: 1504, columns: 7),
    beak: (x: 0.7625, y: 0.4875, width: 0.56, height: 0.36, left: 0, top: 2140, columns: 13),
  ),
  'calandria': (
    whole: (x: -0.4625, y: -0.275, width: 3.06, height: 3.06),
    neck: (x: 0.3401, y: 0.4024),
    body: (x: -0.125, y: -0.225, width: 1.8867, height: 1.8333, left: 0, top: 0, columns: 1),
    legs: (x: 0.0875, y: -0.9125, width: 0.8267, height: 1.28, left: 566, top: 0, columns: 1),
    lids: (x: 0.5, y: 0.6, width: 0.5333, height: 0.2333, left: 814, top: 0, columns: 5),
    wings: (x: -0.9125, y: -0.3125, width: 2.2067, height: 0.9067, left: 0, top: 550, columns: 4),
    head: (x: 0.375, y: 0.5875, width: 0.9867, height: 0.7067, left: 0, top: 1366, columns: 8),
    beak: (x: 0.825, y: 0.4375, width: 0.68, height: 0.4067, left: 0, top: 2002, columns: 12),
  ),
  'tucan': (
    whole: (x: 0.05, y: -0.3125, width: 3.2867, height: 3.2867),
    neck: (x: 0.3587, y: 0.3489),
    body: (x: -0.1375, y: -0.275, width: 1.96, height: 1.8333, left: 0, top: 0, columns: 1),
    legs: (x: 0.0875, y: -0.9125, width: 0.78, height: 1.28, left: 588, top: 0, columns: 1),
    lids: (x: 0.525, y: 0.55, width: 0.3333, height: 0.2333, left: 822, top: 0, columns: 5),
    wings: (x: -0.6875, y: -0.45, width: 1.9067, height: 1.0333, left: 0, top: 550, columns: 6),
    head: (x: 0.3875, y: 0.55, width: 1.0067, height: 0.6333, left: 0, top: 1170, columns: 11),
    beak: (x: 1.1625, y: 0.25, width: 1.3067, height: 0.88, left: 0, top: 1550, columns: 8),
  ),
  'colibri': (
    whole: (x: 0.0875, y: -0.4, width: 2.86, height: 2.86),
    neck: (x: 0.3401, y: 0.1753),
    body: (x: -0.0875, y: -0.45, width: 1.7067, height: 1.6867, left: 0, top: 0, columns: 1),
    legs: (x: 0.075, y: -0.9125, width: 0.6533, height: 1.28, left: 512, top: 0, columns: 1),
    lids: (x: 0.525, y: 0.375, width: 0.48, height: 0.2333, left: 708, top: 0, columns: 5),
    wings: (x: -0.425, y: -0.6, width: 2.3333, height: 0.9867, left: 0, top: 506, columns: 4),
    head: (x: 0.375, y: 0.3, width: 0.9867, height: 0.78, left: 0, top: 1394, columns: 9),
    beak: (x: 1.1, y: 0.175, width: 0.9333, height: 0.5333, left: 0, top: 1862, columns: 10),
  ),
  'lechucita': (
    whole: (x: -0.1, y: -0.1875, width: 2.66, height: 2.66),
    neck: (x: 0.1129, y: 0.5754),
    body: (x: -0.025, y: -0.1625, width: 1.38, height: 1.8067, left: 0, top: 0, columns: 1),
    legs: (x: 0.0875, y: -0.925, width: 0.88, height: 1.3067, left: 414, top: 0, columns: 1),
    lids: (x: 0.3375, y: 0.7125, width: 0.66, height: 0.3067, left: 678, top: 0, columns: 5),
    wings: (x: -0.35, y: -0.2125, width: 2.18, height: 1.2067, left: 0, top: 542, columns: 4),
    head: (x: 0.15, y: 0.7625, width: 1.0333, height: 0.76, left: 0, top: 1628, columns: 8),
    beak: (x: 0.4125, y: 0.575, width: 0.46, height: 0.28, left: 0, top: 2312, columns: 19),
  ),
};
