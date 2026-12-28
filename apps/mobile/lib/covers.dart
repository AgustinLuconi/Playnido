import 'dart:io';

import 'package:flutter/foundation.dart';

import 'api.dart';
import 'files.dart';
import 'models.dart';

/// Las tapas, guardadas en el teléfono: el enlace firmado cambia en cada consulta y vence.
class Covers {
  Covers(this._api, this._folder);

  final Api _api;
  final Directory _folder;
  final _found = <String, File>{};
  final _loading = <String, Future<File?>>{};
  final _failed = <String, DateTime>{};

  /// La tapa si ya está en memoria, para no parpadear al dibujar.
  File? ready(Media item) => _found[_name(item)];

  /// Cómo se guarda. Si le cambian la imagen cambia el nombre, y así no queda la anterior.
  static String? _name(Media item) {
    if (item.coverUrl == null) return null;
    final file = Uri.parse(item.coverUrl!).pathSegments.last;
    return file == 'cover.jpg' ? '${item.id}.jpg' : '${item.id}-$file';
  }

  /// Si no hay tapa para mostrar: el tema no tiene, o recién no se pudo bajar.
  bool missing(Media item) {
    if (item.coverUrl == null) return true;
    final failed = _failed[_name(item)];
    return failed != null && DateTime.now().difference(failed) < const Duration(minutes: 1);
  }

  Future<File?> get(Media item) {
    final found = ready(item);
    if (found != null) return SynchronousFuture(found);
    if (missing(item)) return SynchronousFuture(null);
    final name = _name(item)!;
    // Con llaves: si devolviera lo que saca, se esperaría a sí mismo y no terminaría nunca.
    return _loading[name] ??= _load(item, name).whenComplete(() {
      _loading.remove(name);
    });
  }

  Future<File?> _load(Media item, String name) async {
    final file = File('${_folder.path}/$name');
    try {
      if (!await file.exists()) {
        await writeFile(file, await _api.file(item.coverUrl!));
        await _forgetOthers(item.id, name);
      }
      return _found[name] = file;
    } on ApiException {
      _failed[name] = DateTime.now();
      return null;
    } on FileSystemException {
      _failed[name] = DateTime.now();
      return null;
    }
  }

  /// Borra las imágenes que tuvo antes.
  Future<void> _forgetOthers(String id, String name) async {
    await for (final old in _folder.list()) {
      final other = old.uri.pathSegments.last;
      if (old is File && other.startsWith(id) && !other.startsWith(name)) {
        _found.remove(other);
        await old.delete();
      }
    }
  }
}
