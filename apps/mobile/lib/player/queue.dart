/// La cola de reproducción, sin nada de Flutter. Se comporta igual que la de la web.
library;

import 'dart:math';

class QueueEntry {
  const QueueEntry(this.key, this.id, this.order);

  /// Único en la cola: el mismo tema puede estar dos veces.
  final int key;
  final String id;

  /// Lugar en el orden original, para volver a él al sacar la mezcla.
  final double order;
}

enum Repeat { off, all, one }

int _nextKey = 0;

class PlayQueue {
  const PlayQueue._(this.entries, this.index, this.shuffled);

  static const empty = PlayQueue._([], -1, false);

  /// Sin [startId] y con mezcla, empieza por uno al azar.
  factory PlayQueue.of(List<String> ids, {String? startId, bool shuffled = false, Random? random}) {
    if (ids.isEmpty) return empty;
    final entries = [
      for (final (index, id) in ids.indexed) QueueEntry(_nextKey++, id, index.toDouble()),
    ];
    final start = startId != null
        ? max(0, ids.indexOf(startId))
        : shuffled
        ? (random ?? Random()).nextInt(ids.length)
        : 0;
    final queue = PlayQueue._(entries, start, false);
    return shuffled ? queue.withShuffle(true, random) : queue;
  }

  final List<QueueEntry> entries;
  final int index;
  final bool shuffled;

  QueueEntry? get current => index < 0 ? null : entries[index];
  List<QueueEntry> get upcoming => entries.sublist(index + 1);

  PlayQueue at(int index) => PlayQueue._(entries, index, shuffled);

  PlayQueue withShuffle(bool shuffled, [Random? random]) {
    final current = this.current;
    if (current == null) return PlayQueue._(entries, index, shuffled);
    if (shuffled) {
      final rest = entries.where((entry) => entry != current).toList()..shuffle(random);
      return PlayQueue._([current, ...rest], 0, true);
    }
    final sorted = [...entries]..sort((a, b) => a.order.compareTo(b.order));
    return PlayQueue._(sorted, sorted.indexOf(current), false);
  }

  /// Suma temas para que suenen después de este, o al final.
  PlayQueue insert(List<String> ids, {required bool next}) {
    final current = this.current;
    if (current == null) return PlayQueue.of(ids);
    final orders = entries.map((entry) => entry.order).toList()..sort();
    final from = next ? current.order : orders.last;
    final to = orders.firstWhere((order) => order > from, orElse: () => from + 1);
    final added = [
      for (final (i, id) in ids.indexed)
        QueueEntry(_nextKey++, id, from + (to - from) * (i + 1) / (ids.length + 1)),
    ];
    final at = next ? index + 1 : entries.length;
    return PlayQueue._([...entries]..insertAll(at, added), index, shuffled);
  }

  PlayQueue remove(int key) {
    final at = entries.indexWhere((entry) => entry.key == key);
    if (at < 0 || at == index) return this;
    return PlayQueue._([...entries]..removeAt(at), at < index ? index - 1 : index, shuffled);
  }

  /// Mueve uno de los que vienen. Los lugares se cuentan desde el siguiente al que suena.
  PlayQueue move(int from, int to) {
    final moved = [...entries];
    moved.insert(index + 1 + to, moved.removeAt(index + 1 + from));
    return PlayQueue._(moved, index, shuffled);
  }

  /// Saca lo que ya no se puede reproducir, menos lo que está sonando.
  PlayQueue keepOnly(bool Function(String id) test) {
    final current = this.current;
    final kept = entries.where((entry) => entry == current || test(entry.id)).toList();
    if (kept.length == entries.length) return this;
    return PlayQueue._(kept, current == null ? -1 : kept.indexOf(current), shuffled);
  }

  /// El lugar siguiente (+1) o anterior (-1), dando la vuelta si se repite todo.
  int? neighbor(int step, Repeat repeat) {
    if (index < 0) return null;
    final target = index + step;
    if (target >= 0 && target < entries.length) return target;
    if (repeat != Repeat.all) return null;
    return step > 0 ? 0 : entries.length - 1;
  }
}
