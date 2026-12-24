import 'dart:convert';
import 'dart:io';

/// Lee un JSON guardado. Si falta o se cortó al escribirlo, es como si no hubiera nada.
Future<Object?> readJson(File file) async {
  try {
    return jsonDecode(await file.readAsString());
  } on FileSystemException {
    return null;
  } on FormatException {
    return null;
  }
}

/// Escribe al lado y después reemplaza, para no dejar nunca un archivo a medias.
Future<void> writeFile(File file, List<int> bytes) async {
  await file.parent.create(recursive: true);
  final partial = File('${file.path}.parte');
  await partial.writeAsBytes(bytes, flush: true);
  await partial.rename(file.path);
}

Future<void> writeJson(File file, Object? value) => writeFile(file, utf8.encode(jsonEncode(value)));

Future<void> deleteFolder(Directory folder) async {
  if (await folder.exists()) await folder.delete(recursive: true);
}
