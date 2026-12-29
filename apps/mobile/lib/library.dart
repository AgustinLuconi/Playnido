import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';

import 'api.dart';
import 'files.dart';
import 'models.dart';

/// La biblioteca de la cuenta. Guarda una copia en el teléfono para abrir sin internet y anota
/// lo que se escuchó sin conexión para mandarlo después.
class Library extends ChangeNotifier {
  Library(this._api, Directory folder)
    : _cache = File('${folder.path}/biblioteca.json'),
      _pendingFile = File('${folder.path}/pendientes.json');

  final Api _api;
  final File _cache;
  final File _pendingFile;

  var _items = <String, Media>{};

  /// Lo de otras personas que está en favoritos, listas o historial.
  var _saved = <String, Media>{};

  /// Lo que se vio en Explorar. Dura mientras la app está abierta.
  final _seen = <String, Media>{};
  List<Playlist> playlists = [];
  List<String> _history = [];
  bool _autoplay = true;
  bool offline = false;
  bool loaded = false;
  String? error;

  // Lo que falta contarle al servidor: la última posición de cada uno y cuántas veces sonó.
  final _positions = <String, double>{};
  final _plays = <String, int>{};
  Future<void>? _sending;
  Future<void> _writing = Future.value();
  Timer? _polling;
  final _waitingSince = <String, DateTime>{};
  bool _disposed = false;

  /// Lo que subió esta cuenta.
  Iterable<Media> get items => _items.values;
  Iterable<Media> get all => [..._items.values, ..._saved.values];
  List<Media> get music => items.where((item) => !item.isVideo).toList();
  List<Media> get videos => items.where((item) => item.isVideo).toList();
  List<Media> get favorites => all.where((item) => item.favorite).toList();
  List<Media> get history => pick(_history.toSet());

  Media? operator [](String id) => _items[id] ?? _saved[id] ?? _seen[id];
  List<Media> pick(Iterable<String> ids) => ids.map((id) => this[id]).nonNulls.toList();

  /// Recuerda lo que se encontró en Explorar, para poder reproducirlo o guardarlo.
  void see(Iterable<Media> found) {
    for (final item in found) {
      if (this[item.id] == null) _seen[item.id] = item;
    }
  }

  void _put(Media item) {
    for (final group in [_items, _saved, _seen]) {
      if (group.containsKey(item.id)) {
        group[item.id] = item;
        return;
      }
    }
  }

  /// Lo que se marca o se escucha queda entre lo guardado.
  void _keep(String id) {
    final item = _seen.remove(id);
    if (item != null) _saved[id] = item;
  }

  Future<void> open() async {
    if (await readJson(_pendingFile) case {'posiciones': final Map p, 'escuchas': final Map e}) {
      _positions.addAll(p.map((id, value) => MapEntry(id as String, (value as num).toDouble())));
      _plays.addAll(e.cast<String, int>());
    }
    final saved = await readJson(_cache);
    if (saved case {
      'temas': final List items,
      'listas': final List playlists,
      'historial': final List history,
    }) {
      List<Media> read(List<dynamic> list) => [
        for (final json in list) Media.fromJson(json as Map<String, dynamic>),
      ];
      _items = _byId(read(items));
      _saved = _byId(read(saved['ajenos'] as List? ?? const []));
      this.playlists = [
        for (final json in playlists) Playlist.fromJson(json as Map<String, dynamic>),
      ];
      _history = history.cast<String>();
      _autoplay = saved['seguir'] as bool? ?? true;
      loaded = true;
    }
    _changed();
    await refresh();
  }

  Future<void> refresh() async {
    try {
      await _send();
      final (library, playlists, history) = await (
        _api.library(),
        _api.playlists(),
        _api.history(),
      ).wait;
      _items = _byId(library.items);
      _saved = _byId(library.saved);
      this.playlists = playlists;
      _history = history;
      offline = false;
      loaded = true;
      error = null;
      _save();
    } on ParallelWaitError catch (failure) {
      final (a, b, c) = failure.errors as (AsyncError?, AsyncError?, AsyncError?);
      _failed((a ?? b ?? c)!.error);
    } on ApiException catch (failure) {
      _failed(failure);
    }
    _changed();
    _polling?.cancel();
    // Mientras el servidor convierte algo, se mira cada tanto cómo va.
    final converting = items.where((item) => item.status == 'processing');
    if (!_disposed && !offline && converting.isNotEmpty) {
      // Un video puede esperar horas a que se prenda la compu que los convierte: después de un
      // minuto quieto se pregunta menos, así el servidor puede dormir.
      final now = DateTime.now();
      final stuck = converting.every((item) {
        final since = _waitingSince.putIfAbsent(item.id, () => now);
        return item.isWaiting && now.difference(since).inSeconds > 60;
      });
      final wait = stuck ? 60 : 5;
      _polling = Timer(Duration(seconds: wait), refresh);
    }
  }

  void _failed(Object failure) {
    offline = failure is ApiException && failure.isOffline;
    error = failure is ApiException ? failure.message : 'No pudimos actualizar tu biblioteca.';
  }

  Map<String, Media> _byId(Iterable<Media> items) => {
    for (final item in items) item.id: item.copyWith(position: _positions[item.id]),
  };

  // --- Favoritos y listas: se cambia primero en pantalla y se deshace si el servidor no puede ---

  Future<void> setFavorite(Media item, bool favorite) async {
    void put(bool value) {
      final current = this[item.id];
      if (current != null) _put(current.copyWith(favorite: value));
      if (value) _keep(item.id);
      _changed();
    }

    put(favorite);
    try {
      await _api.setFavorite(item.id, favorite);
      _save();
    } on ApiException {
      put(!favorite);
      rethrow;
    }
  }

  /// Cambia los datos y la imagen de algo propio. Con [removePicture] vuelve a tener su ave.
  Future<void> edit(
    Media item, {
    required String title,
    required String artist,
    required String album,
    List<int>? picture,
    bool removePicture = false,
  }) async {
    final same =
        title == item.title && artist == (item.artist ?? '') && album == (item.album ?? '');
    if (!same) await _api.edit(item.id, title: title, artist: artist, album: album);
    if (picture != null || removePicture) await _api.setCover(item.id, picture);
    await refresh();
  }

  Future<Playlist> createPlaylist(String name) async {
    final playlist = await _api.createPlaylist(name);
    playlists = [...playlists, playlist];
    _save();
    _changed();
    return playlist;
  }

  Future<void> renamePlaylist(Playlist playlist, String name) => _changeList(
    Playlist(id: playlist.id, name: name, itemIds: playlist.itemIds),
    () => _api.renamePlaylist(playlist.id, name),
  );

  Future<void> addToPlaylist(Playlist playlist, Media item) async {
    await _changeList(
      Playlist(
        id: playlist.id,
        name: playlist.name,
        itemIds: [...playlist.itemIds.where((id) => id != item.id), item.id],
      ),
      () => _api.addToPlaylist(playlist.id, item.id),
    );
    _keep(item.id);
    _save();
  }

  Future<void> removeFromPlaylist(Playlist playlist, Media item) => _changeList(
    Playlist(
      id: playlist.id,
      name: playlist.name,
      itemIds: [...playlist.itemIds.where((id) => id != item.id)],
    ),
    () => _api.removeFromPlaylist(playlist.id, item.id),
  );

  Future<void> reorderPlaylist(Playlist playlist, List<String> itemIds) => _changeList(
    Playlist(id: playlist.id, name: playlist.name, itemIds: itemIds),
    () => _api.reorderPlaylist(playlist.id, itemIds),
  );

  Future<void> removePlaylist(Playlist playlist) async {
    await _api.removePlaylist(playlist.id);
    playlists = playlists.where((other) => other.id != playlist.id).toList();
    _save();
    _changed();
  }

  Future<void> _changeList(Playlist changed, Future<void> Function() send) async {
    final before = playlists;
    playlists = [for (final list in playlists) list.id == changed.id ? changed : list];
    _changed();
    try {
      await send();
      _save();
    } on ApiException {
      playlists = before;
      _changed();
      rethrow;
    }
  }

  // --- Lo que se escucha ---

  /// Si al terminar la cola sigue con cosas parecidas.
  bool get autoplay => _autoplay;
  set autoplay(bool value) {
    _autoplay = value;
    _save();
    _changed();
  }

  /// Con qué seguir después de [id]. Vacío si no se puede saber.
  Future<List<Media>> related(String id) async {
    try {
      final found = await _api.related(id);
      see(found);
      return found;
    } on ApiException {
      return [];
    }
  }

  void savePosition(String id, double seconds) {
    final item = this[id];
    if (item == null) return;
    _put(item.copyWith(position: seconds));
    _positions[id] = seconds;
    unawaited(_sendLater());
  }

  void addPlay(String id) {
    _keep(id);
    _plays.update(id, (count) => count + 1, ifAbsent: () => 1);
    _history = [id, ..._history.where((other) => other != id)];
    _changed();
    unawaited(_sendLater());
  }

  Future<void> _sendLater() async {
    _savePending();
    try {
      await _send();
    } on ApiException {
      // Queda anotado y sale con la próxima actualización.
    }
  }

  Future<void> _send() => _sending ??= _sendPending().whenComplete(() => _sending = null);

  Future<void> _sendPending() async {
    if (_positions.isEmpty && _plays.isEmpty) return;
    try {
      for (final id in _plays.keys.toList()) {
        while ((_plays[id] ?? 0) > 0) {
          await _ignoringMissing(() => _api.addPlay(id));
          _plays[id] = _plays[id]! - 1;
        }
        _plays.remove(id);
      }
      while (_positions.isNotEmpty) {
        final MapEntry(key: id, value: seconds) = _positions.entries.first;
        await _ignoringMissing(() => _api.savePosition(id, seconds));
        // Si mientras tanto avanzó, queda anotada la nueva.
        if (_positions[id] == seconds) _positions.remove(id);
      }
    } finally {
      _savePending();
    }
  }

  /// Lo que se borró desde la web ya no tiene dónde anotarse.
  static Future<void> _ignoringMissing(Future<void> Function() send) async {
    try {
      await send();
    } on ApiException catch (error) {
      if (error.status != 404) rethrow;
    }
  }

  void _save() => _write(_cache, {
    'temas': [for (final item in items) item.toJson()],
    'ajenos': [for (final item in _saved.values) item.toJson()],
    'listas': [for (final list in playlists) list.toJson()],
    'historial': _history,
    'seguir': _autoplay,
  });

  void _savePending() => _write(_pendingFile, {
    'posiciones': {..._positions},
    'escuchas': {..._plays},
  });

  void _write(File file, Object value) {
    if (_disposed) return;
    _writing = _writing.then((_) => writeJson(file, value)).catchError((Object error) {
      debugPrint('No se pudo guardar en el teléfono: $error');
    });
  }

  void _changed() {
    if (!_disposed) notifyListeners();
  }

  /// Espera a que termine lo que se está guardando, para poder borrar la carpeta.
  Future<void> close() async {
    _disposed = true;
    _polling?.cancel();
    await _writing;
  }

  @override
  void dispose() {
    _disposed = true;
    _polling?.cancel();
    super.dispose();
  }
}

/// Sin mayúsculas ni tildes: "cancion" encuentra "Canción".
String normalize(String text) {
  const from = 'áàâãäåéèêëíìîïóòôõöúùûüñç';
  const to = 'aaaaaaeeeeiiiiooooouuuunc';
  final result = StringBuffer();
  for (final char in text.toLowerCase().split('')) {
    final at = from.indexOf(char);
    result.write(at < 0 ? char : to[at]);
  }
  return result.toString().replaceAll(RegExp('[\u0300-\u036f]'), '');
}

/// Cada palabra tiene que aparecer en el título, el artista o el álbum, en cualquier orden.
List<Media> search(Iterable<Media> items, String query) {
  final words = normalize(query).split(RegExp(r'\s+')).where((word) => word.isNotEmpty).toList();
  if (words.isEmpty) return [];
  return items.where((item) {
    final text = normalize([item.title, item.artist, item.album].nonNulls.join(' '));
    return words.every(text.contains);
  }).toList();
}
