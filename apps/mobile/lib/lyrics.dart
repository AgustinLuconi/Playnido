import 'dart:convert';
import 'dart:io';

import 'api.dart';
import 'files.dart';
import 'models.dart';

/// Una línea de la letra. [at] es null si la letra no tiene tiempos.
class LyricLine {
  const LyricLine(this.at, this.text);

  final Duration? at;
  final String text;
}

final _stamp = RegExp(r'^\s*\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]');
final _tag = RegExp(r'^\s*\[([a-z#]+):(.*)\]\s*$', caseSensitive: false);
final _word = RegExp(r'<\d+:\d+(?:[.:]\d+)?>');

/// Lee texto común o LRC, donde cada línea dice en qué momento va: `[01:23.45]Texto`.
List<LyricLine> parseLyrics(String text) {
  final plain = <LyricLine>[];
  final timed = <(double, String)>[];
  var offset = 0.0;
  for (final line in const LineSplitter().convert(text)) {
    if (_tag.firstMatch(line) case final tag?) {
      // [offset:+500] adelanta la letra medio segundo. Los demás datos no se muestran.
      if (tag[1]!.toLowerCase() == 'offset') {
        offset = (double.tryParse(tag[2]!.trim()) ?? 0) / 1000;
      }
      continue;
    }
    final stamps = <double>[];
    var rest = line;
    for (var stamp = _stamp.firstMatch(rest); stamp != null; stamp = _stamp.firstMatch(rest)) {
      stamps.add(int.parse(stamp[1]!) * 60 + double.parse(stamp[2]!.replaceFirst(':', '.')));
      rest = rest.substring(stamp.end);
    }
    rest = rest.replaceAll(_word, '').trim();
    for (final at in stamps) {
      timed.add((at, rest));
    }
    if (stamps.isEmpty) plain.add(LyricLine(null, rest));
  }
  if (timed.isEmpty) {
    bool filled(LyricLine line) => line.text.isNotEmpty;
    final first = plain.indexWhere(filled);
    return first < 0 ? [] : plain.sublist(first, plain.lastIndexWhere(filled) + 1);
  }
  timed.sort((a, b) => a.$1.compareTo(b.$1));
  return [
    for (final (at, text) in timed)
      LyricLine(Duration(milliseconds: ((at - offset) * 1000).round().clamp(0, 1 << 40)), text),
  ];
}

/// Cuál va en este momento, o -1 si todavía no empezó o no tiene tiempos.
int lineAt(List<LyricLine> lines, Duration position) =>
    lines.lastIndexWhere((line) => line.at != null && line.at! <= position);

/// Las letras, con una copia en el teléfono de las que ya se vieron o se descargaron.
class Lyrics {
  Lyrics(this._api, this._folder);

  final Api _api;
  final Directory _folder;

  /// Pide la última versión y, si no hay conexión, usa la copia.
  Future<List<LyricLine>> get(Media item) async {
    final file = File('${_folder.path}/${item.id}.txt');
    try {
      final text = await _api.lyrics(item.id);
      await writeFile(file, utf8.encode(text));
      return parseLyrics(text);
    } on ApiException catch (error) {
      if (!error.isOffline || !await file.exists()) rethrow;
      return parseLyrics(await file.readAsString());
    }
  }

  /// Guarda la copia junto con una descarga. Si no se puede, la descarga sigue igual.
  Future<void> keep(Media item) async {
    if (!item.hasLyrics) return;
    try {
      await get(item);
    } on ApiException {
      // Se vuelve a intentar al abrirla.
    }
  }
}
