import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'api.dart';
import 'covers.dart';
import 'downloads.dart';
import 'files.dart';
import 'library.dart';
import 'lyrics.dart';
import 'models.dart';
import 'player/engine.dart';
import 'player/player.dart';
import 'player/source.dart';
import 'rhythm.dart';

/// Con qué cuenta y en qué servidor se entró.
class Session {
  const Session({required this.server, required this.token, required this.user});

  final Uri server;
  final String token;
  final User user;
}

/// Guarda la sesión en el almacén seguro de Android.
class SessionStore {
  const SessionStore();

  static const _storage = FlutterSecureStorage();
  static const _key = 'sesion';

  Future<Session?> read() async {
    try {
      final saved = await _storage.read(key: _key);
      if (saved == null) return null;
      final json = jsonDecode(saved) as Map<String, dynamic>;
      return Session(
        server: Uri.parse(json['servidor'] as String),
        token: json['token'] as String,
        user: User.fromJson(json['usuario'] as Map<String, dynamic>),
      );
    } catch (_) {
      // Si el almacén cambió de clave, por ejemplo al pasar a otro teléfono, se entra de nuevo.
      return null;
    }
  }

  Future<void> write(Session session) => _storage.write(
    key: _key,
    value: jsonEncode({
      'servidor': session.server.toString(),
      'token': session.token,
      'usuario': session.user.toJson(),
    }),
  );

  Future<void> clear() => _storage.delete(key: _key);
}

/// Todo lo que vive mientras hay alguien adentro.
class Account {
  Account(
    this.session, {
    required Directory support,
    required Directory temporary,
    required void Function() onExpired,
    Api? api,
    Engine? engine,
    Transfer? transfer,
  }) : folder = Directory('${support.path}/${_folderOf(session)}'),
       api = api ?? Api(session.server, token: session.token, onExpired: onExpired) {
    library = Library(this.api, folder);
    covers = Covers(this.api, Directory('${folder.path}/tapas'));
    lyrics = Lyrics(this.api, Directory('${folder.path}/letras'));
    rhythms = Rhythms(this.api, Directory('${folder.path}/ritmos'));
    downloads = Downloads(
      this.api,
      covers,
      lyrics,
      rhythms,
      transfer ?? BackgroundTransfer('${_folderOf(session)}/descargas'),
      Directory('${folder.path}/descargas'),
    );
    player = Player(
      library,
      downloads,
      Sources(this.api, downloads, Directory('${temporary.path}/listas')),
      engine ?? VideoEngine(),
    );
    library.addListener(_cleanDownloads);
  }

  static String _folderOf(Session session) => 'cuentas/${session.user.id}';

  final Session session;

  /// Quién entró, al día con lo que haya cambiado en la web.
  late final user = ValueNotifier(session.user);
  bool _closed = false;
  final Directory folder;
  final Api api;
  late final Library library;
  late final Covers covers;
  late final Lyrics lyrics;
  late final Rhythms rhythms;
  late final Downloads downloads;
  late final Player player;

  Future<void> open() async {
    await downloads.open();
    await library.open();
    await _refreshUser();
  }

  Future<void> _refreshUser() async {
    if (_closed || library.offline || library.error != null) return;
    try {
      final fresh = await api.me();
      if (!_closed && !fresh.sameAs(user.value)) user.value = fresh;
    } on ApiException {
      // Queda lo que se sabía al entrar.
    }
  }

  void _cleanDownloads() {
    // Sin conexión, la lista puede estar vieja: no se borra nada por las dudas.
    if (library.loaded && !library.offline && library.error == null) {
      downloads.keepOnly((id) => library[id] != null);
    }
  }

  /// Con [forget] no deja nada de esta cuenta en el teléfono.
  Future<void> close({required bool forget}) async {
    _closed = true;
    library.removeListener(_cleanDownloads);
    await player.stop();
    if (forget) {
      await downloads.removeAll();
      try {
        await api.logout();
      } on ApiException {
        // Sin conexión la sesión del servidor vence sola.
      }
    }
    await downloads.close();
    await library.close();
    if (forget) await deleteFolder(folder);
    player.dispose();
    downloads.dispose();
    library.dispose();
    user.dispose();
    api.close();
  }
}
