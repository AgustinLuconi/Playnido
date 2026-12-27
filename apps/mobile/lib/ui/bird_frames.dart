/// El centro y el tamaño de un cuadro, en la medida del modelo.
typedef BirdFrame = ({double x, double y, double width, double height});
typedef BirdFrames = ({BirdFrame whole, BirdFrame branch, BirdFrame body, BirdFrame head});

/// Dónde va cada lámina de `assets/birds`. Los mismos valores están en la web (`frames.json`).
const Map<String, BirdFrames> birdFrames = {
  'cardenal': (
    whole: (x: -0.3167, y: -0.0667, width: 2.8333, height: 2.8333),
    branch: (x: 0.0, y: -1.35, width: 9.2, height: 1.7),
    body: (x: -0.45, y: -0.05, width: 2.5333, height: 1.7333),
    head: (x: 0.5167, y: 0.8167, width: 1.1333, height: 1.2083),
  ),
  'hornero': (
    whole: (x: -0.2, y: -0.1667, width: 2.6417, height: 2.6417),
    branch: (x: 0.0, y: -1.35, width: 9.2, height: 1.7),
    body: (x: -0.35, y: -0.05, width: 2.3333, height: 1.7333),
    head: (x: 0.55, y: 0.6833, width: 1.2, height: 0.9417),
  ),
  'benteveo': (
    whole: (x: -0.2667, y: -0.1667, width: 2.7667, height: 2.7667),
    branch: (x: 0.0, y: -1.35, width: 9.2, height: 1.7),
    body: (x: -0.45, y: -0.05, width: 2.5333, height: 1.7333),
    head: (x: 0.5833, y: 0.6833, width: 1.275, height: 0.9417),
  ),
  'naranjero': (
    whole: (x: -0.3333, y: -0.1667, width: 2.6417, height: 2.6417),
    branch: (x: 0.0, y: -1.35, width: 9.2, height: 1.7),
    body: (x: -0.45, y: -0.05, width: 2.5333, height: 1.7333),
    head: (x: 0.5, y: 0.6833, width: 1.1, height: 0.9417),
  ),
  'calandria': (
    whole: (x: -0.4667, y: -0.1667, width: 3.1, height: 3.1),
    branch: (x: 0.0, y: -1.35, width: 9.2, height: 1.7),
    body: (x: -0.6, y: -0.05, width: 2.8333, height: 1.7333),
    head: (x: 0.55, y: 0.6833, width: 1.2, height: 0.9417),
  ),
  'tucan': (
    whole: (x: 0.05, y: -0.2, width: 3.3417, height: 3.3417),
    branch: (x: 0.0, y: -1.35, width: 9.2, height: 1.7),
    body: (x: -0.4, y: -0.1, width: 2.5, height: 1.7083),
    head: (x: 0.8833, y: 0.6167, width: 1.8667, height: 1.0083),
  ),
  'colibri': (
    whole: (x: 0.0833, y: -0.3, width: 2.8667, height: 2.8667),
    branch: (x: 0.0, y: -1.35, width: 9.2, height: 1.7),
    body: (x: -0.4333, y: -0.3, width: 2.375, height: 1.6417),
    head: (x: 0.7833, y: 0.4167, width: 1.6667, height: 0.9417),
  ),
  'lechucita': (
    whole: (x: -0.1, y: -0.1167, width: 2.7333, height: 2.7333),
    branch: (x: 0.0, y: -1.35, width: 9.2, height: 1.7),
    body: (x: -0.3333, y: -0.0333, width: 2.2333, height: 1.7667),
    head: (x: 0.15, y: 0.8, width: 1.075, height: 0.9083),
  ),
};
