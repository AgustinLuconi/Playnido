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

  /// La tapa si ya está en memoria, para no parpadear al dibujar.
  File? ready(Media item) => _found[item.id];

  Future<File?> get(Media item) {
    final found = _found[item.id];
    if (found != null) return SynchronousFuture(found);
    if (item.coverUrl == null) return SynchronousFuture(null);
    return _loading[item.id] ??= _load(item).whenComplete(() => _loading.remove(item.id));
  }

  Future<File?> _load(Media item) async {
    final file = File('${_folder.path}/${item.id}.jpg');
    try {
      if (!await file.exists()) await writeFile(file, await _api.file(item.coverUrl!));
      return _found[item.id] = file;
    } on ApiException {
      return null;
    } on FileSystemException {
      return null;
    }
  }
}
