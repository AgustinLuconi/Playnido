/// Prepara las listas HLS para que el reproductor las lea del teléfono.
///
/// La API pide la sesión para dar las listas, pero las partes del video están en enlaces firmados
/// que pueden ser de otro servidor. Si la app baja las listas y le da al reproductor las copias,
/// la sesión nunca sale hacia el almacenamiento. Las descargas usan el mismo mecanismo.
library;

final _uri = RegExp('URI="([^"]+)"');
final _safeName = RegExp(r'^[\w-]+\.m3u8$');
final _height = RegExp(r'RESOLUTION=\d+x(\d+)');

/// Los nombres de las listas que menciona la lista principal.
List<String> playlistNames(String master) {
  final names = _addresses(master).toSet().toList();
  for (final name in names) {
    // Se usa como nombre de archivo: no puede apuntar a otra carpeta.
    if (!_safeName.hasMatch(name)) throw FormatException('Lista HLS inesperada', name);
  }
  return names;
}

/// El archivo donde están todas las partes de una calidad.
String fileUrl(String playlist) {
  final urls = _addresses(playlist).toSet();
  if (urls.length != 1) throw const FormatException('Se esperaba un solo archivo por calidad');
  return urls.single;
}

/// Cambia el archivo de una lista: por el enlace completo o por el nombre de la copia local.
String withFile(String playlist, String file) => playlist
    .split('\n')
    .map((line) {
      if (line.startsWith('#')) return line.replaceAll(_uri, 'URI="$file"');
      return line.trim().isEmpty ? line : file;
    })
    .join('\n');

/// Deja solo la mejor calidad, que es la que se descarga.
String onlyBest(String master) {
  final lines = master.split('\n');
  var best = -1;
  var bestHeight = -1;
  for (final (index, line) in lines.indexed) {
    if (!line.startsWith('#EXT-X-STREAM-INF')) continue;
    final height = int.parse(_height.firstMatch(line)?.group(1) ?? '0');
    if (height > bestHeight) (best, bestHeight) = (index, height);
  }
  if (best < 0) throw const FormatException('La lista no tiene calidades');
  return [
    for (final (index, line) in lines.indexed)
      if (index == best ||
          index == best + 1 ||
          (line.startsWith('#') && !line.startsWith('#EXT-X-STREAM-INF')))
        line,
    '',
  ].join('\n');
}

Iterable<String> _addresses(String playlist) sync* {
  for (final line in playlist.split('\n')) {
    if (line.startsWith('#')) {
      final uri = _uri.firstMatch(line)?.group(1);
      if (uri != null) yield uri;
    } else if (line.trim().isNotEmpty) {
      yield line.trim();
    }
  }
}
