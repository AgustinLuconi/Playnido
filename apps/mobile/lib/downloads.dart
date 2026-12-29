import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:background_downloader/background_downloader.dart' as bg;
import 'package:flutter/foundation.dart';

import 'api.dart';
import 'covers.dart';
import 'files.dart';
import 'hls.dart';
import 'lyrics.dart';
import 'models.dart';
import 'rhythm.dart';

enum DownloadState { downloading, ready, failed }

/// Cómo va un archivo que se está bajando.
class TransferUpdate {
  const TransferUpdate(
    this.itemId,
    this.file, {
    this.progress = 0,
    this.done = false,
    this.failed = false,
  });

  final String itemId;
  final String file;
  final double progress;
  final bool done;
  final bool failed;
}

/// Baja archivos aunque la app no esté a la vista.
abstract class Transfer {
  Stream<TransferUpdate> get updates;

  /// Recupera lo que pasó mientras la app estaba cerrada.
  Future<void> resume();
  Future<bool> start(String itemId, String file, Uri url);
  Future<void> cancel(String itemId, Iterable<String> files);
}

/// Usa el sistema de tareas de Android, que sigue y reintenta por su cuenta.
class BackgroundTransfer implements Transfer {
  /// [folder] es relativa a la carpeta privada de la app.
  BackgroundTransfer(this.folder);

  final String folder;

  // El paquete deja escuchar una sola vez, y acá se escucha de nuevo en cada ingreso.
  static final _all = bg.FileDownloader().updates.asBroadcastStream();

  String _taskId(String itemId, String file) => '$itemId/$file';

  @override
  Stream<TransferUpdate> get updates => _all.map((update) {
    final [itemId, file] = update.task.taskId.split('/');
    return switch (update) {
      bg.TaskProgressUpdate(:final progress) => TransferUpdate(
        itemId,
        file,
        // Los valores negativos son avisos de estado, que ya llegan aparte.
        progress: progress.clamp(0, 1),
      ),
      bg.TaskStatusUpdate(:final status) => TransferUpdate(
        itemId,
        file,
        done: status == bg.TaskStatus.complete,
        failed: status == bg.TaskStatus.failed || status == bg.TaskStatus.notFound,
      ),
    };
  });

  @override
  Future<void> resume() => bg.FileDownloader().start(autoCleanDatabase: true);

  @override
  Future<bool> start(String itemId, String file, Uri url) => bg.FileDownloader().enqueue(
    bg.DownloadTask(
      taskId: _taskId(itemId, file),
      url: url.toString(),
      filename: file,
      directory: '$folder/$itemId',
      baseDirectory: bg.BaseDirectory.applicationSupport,
      updates: bg.Updates.statusAndProgress,
      retries: 3,
      allowPause: true,
    ),
  );

  @override
  Future<void> cancel(String itemId, Iterable<String> files) async {
    final ids = [for (final file in files) _taskId(itemId, file)];
    await bg.FileDownloader().cancelTasksWithIds(ids);
    await bg.FileDownloader().database.deleteRecordsWithIds(ids);
  }
}

class _Download {
  _Download(this.isHls, this.files, {this.audio = false});

  final bool isHls;

  /// Si tiene la versión de solo audio.
  final bool audio;

  /// Cuánto bajó de cada archivo, de 0 a 1.
  final Map<String, double> files;
  bool failed = false;

  bool get ready => files.values.every((progress) => progress >= 1);
}

/// Lo descargado. Cada tema tiene su carpeta con un `info.json` y sus archivos.
class Downloads extends ChangeNotifier {
  Downloads(this._api, this._covers, this._lyrics, this._rhythms, this._transfer, this._folder);

  static const _audioFile = 'tema';

  final Api _api;
  final Covers _covers;
  final Lyrics _lyrics;
  final Rhythms _rhythms;
  final Transfer _transfer;
  final Directory _folder;
  final _items = <String, _Download>{};
  StreamSubscription<TransferUpdate>? _updates;
  Future<void> _writing = Future.value();
  bool _disposed = false;

  Directory _of(String id) => Directory('${_folder.path}/$id');
  File _info(String id) => File('${_folder.path}/$id/info.json');

  Iterable<String> get ids => _items.keys;

  DownloadState? state(String id) {
    final item = _items[id];
    if (item == null) return null;
    if (item.failed) return DownloadState.failed;
    return item.ready ? DownloadState.ready : DownloadState.downloading;
  }

  bool isReady(String id) => state(id) == DownloadState.ready;

  double progress(String id) {
    final item = _items[id];
    if (item == null) return 0;
    // En un video, casi todo el peso es la imagen.
    double weight(String file) => file.startsWith('audio') ? 1 : 8;
    final total = item.files.keys.fold(0.0, (sum, file) => sum + weight(file));
    return item.files.entries.fold(0.0, (sum, e) => sum + weight(e.key) * e.value) / total;
  }

  /// El archivo para reproducir, o null si no está descargado.
  File? source(String id, {bool audioOnly = false}) {
    if (!isReady(id)) return null;
    final item = _items[id]!;
    final name = !item.isHls
        ? _audioFile
        : audioOnly && item.audio
        ? 'audio.m3u8'
        : 'master.m3u8';
    return File('${_of(id).path}/$name');
  }

  bool hasAudio(String id) => _items[id]?.audio ?? false;

  Future<void> open() async {
    _updates = _transfer.updates.listen(_onUpdate);
    if (await _folder.exists()) {
      await for (final entry in _folder.list()) {
        final id = entry.uri.pathSegments.lastWhere((part) => part.isNotEmpty);
        if (await readJson(_info(id)) case {
          'hls': final bool isHls,
          'audio': final bool audio,
          'archivos': final List files,
          'listos': final List done,
        }) {
          _items[id] = _Download(isHls, {
            for (final file in files.cast<String>()) file: done.contains(file) ? 1 : 0,
          }, audio: audio);
        }
      }
    }
    _changed();
    await _transfer.resume();
  }

  Future<void> add(Media item) async {
    if (_items.containsKey(item.id)) await remove(item.id);
    final download = _items[item.id] = _Download(item.isVideo, {_audioFile: 0});
    _changed();
    try {
      final source = await _api.play(item.id);
      unawaited(_covers.get(item));
      unawaited(_lyrics.keep(item));
      unawaited(_rhythms.get(item));
      final urls = source.isHls
          ? await _prepareVideo(item.id, source)
          : {_audioFile: _api.resolve(source.url)};
      if (_items[item.id] != download) return; // Lo canceló mientras tanto.
      final prepared = _items[item.id] = _Download(source.isHls, {
        for (final file in urls.keys) file: 0,
      }, audio: source.audioUrl != null);
      await _saveInfo(item.id);
      for (final MapEntry(key: file, value: url) in urls.entries) {
        if (!await _transfer.start(item.id, file, url)) prepared.failed = true;
      }
    } catch (_) {
      if (_items[item.id] == download) _items.remove(item.id);
      _changed();
      rethrow;
    }
    _changed();
  }

  /// Guarda las listas apuntando a las copias y devuelve qué archivos hay que bajar.
  Future<Map<String, Uri>> _prepareVideo(String id, PlaySource source) async {
    final masterUrl = _api.resolve(source.url);
    final master = onlyBest(await _api.text(masterUrl));
    final folder = _of(id).path;
    final urls = <String, Uri>{};
    for (final name in playlistNames(master)) {
      final playlist = await _api.text(masterUrl.resolve(name));
      final file = '${name.split('.').first}.mp4';
      urls[file] = _api.resolve(fileUrl(playlist));
      await writeFile(File('$folder/$name'), utf8.encode(withFile(playlist, file)));
    }
    await writeFile(File('$folder/master.m3u8'), utf8.encode(master));
    return urls;
  }

  Future<void> remove(String id) async {
    final item = _items.remove(id);
    _changed();
    if (item != null && !item.ready) await _transfer.cancel(id, item.files.keys);
    await _writing;
    await deleteFolder(_of(id));
  }

  Future<void> removeAll() async {
    for (final id in ids.toList()) {
      await remove(id);
    }
  }

  /// Lo que se borró de la biblioteca desde la web tampoco queda en el teléfono.
  Future<void> keepOnly(bool Function(String id) test) async {
    for (final id in ids.where((id) => !test(id)).toList()) {
      await remove(id);
    }
  }

  Future<int> usedBytes() async {
    if (!await _folder.exists()) return 0;
    return _folder
        .list(recursive: true)
        .where((entry) => entry is File)
        .asyncMap((entry) async => (await entry.stat()).size)
        .fold<int>(0, (total, size) => total + size);
  }

  void _onUpdate(TransferUpdate update) {
    final item = _items[update.itemId];
    final before = item?.files[update.file];
    if (item == null || before == null || before >= 1) return;
    if (update.failed) {
      item.failed = true;
    } else if (update.done) {
      item.files[update.file] = 1;
      unawaited(_saveInfo(update.itemId));
    } else if (update.progress > before) {
      // Queda apenas abajo de 1 hasta que el sistema confirma que el archivo está completo.
      item.files[update.file] = update.progress.clamp(0, 0.99);
    }
    _changed();
  }

  /// De a uno por vez: dos archivos pueden terminar casi juntos.
  Future<void> _saveInfo(String id) =>
      _writing = _writing.then((_) => _writeInfo(id)).catchError((Object error) {
        debugPrint('No se pudo anotar la descarga: $error');
      });

  Future<void> _writeInfo(String id) async {
    final item = _items[id];
    if (item == null) return;
    await writeJson(_info(id), {
      'hls': item.isHls,
      'audio': item.audio,
      'archivos': item.files.keys.toList(),
      'listos': [
        for (final MapEntry(:key, :value) in item.files.entries)
          if (value >= 1) key,
      ],
    });
  }

  void _changed() {
    if (!_disposed) notifyListeners();
  }

  /// Deja de escuchar y espera a que termine lo que se está anotando.
  Future<void> close() async {
    await _updates?.cancel();
    await _writing;
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}
