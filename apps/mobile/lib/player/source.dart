import 'dart:convert';
import 'dart:io';

import '../api.dart';
import '../downloads.dart';
import '../files.dart';
import '../hls.dart';
import '../models.dart';

/// El archivo o enlace encontrado, y si un video tiene el sonido aparte.
typedef Found = ({Uri uri, bool hasAudio});

/// De dónde sale lo que se va a reproducir: primero lo descargado, después el servidor.
class Sources {
  Sources(this._api, this._downloads, this._folder);

  final Api _api;
  final Downloads _downloads;

  /// Para las listas del video que se está mirando.
  final Directory _folder;

  Future<Found> find(Media item, {required bool audioOnly}) async {
    final local = _downloads.source(item.id, audioOnly: audioOnly);
    if (local != null) return (uri: local.uri, hasAudio: _downloads.hasAudio(item.id));

    final source = await _api.play(item.id);
    if (!source.isHls) return (uri: _api.resolve(source.url), hasAudio: false);
    final uri = audioOnly && source.audioUrl != null
        ? await _copy(item.id, _api.resolve(source.audioUrl!))
        : await _copyAll(item.id, _api.resolve(source.url));
    return (uri: uri, hasAudio: source.audioUrl != null);
  }

  Future<Uri> _copyAll(String id, Uri masterUrl) async {
    final master = await _api.text(masterUrl);
    await Future.wait(playlistNames(master).map((name) => _copy(id, masterUrl.resolve(name))));
    return _write(id, 'master.m3u8', master);
  }

  Future<Uri> _copy(String id, Uri url) async {
    final playlist = await _api.text(url);
    final file = _api.resolve(fileUrl(playlist)).toString();
    return _write(id, url.pathSegments.last, withFile(playlist, file));
  }

  Future<Uri> _write(String id, String name, String content) async {
    final file = File('${_folder.path}/$id/$name');
    await writeFile(file, utf8.encode(content));
    return file.uri;
  }
}
