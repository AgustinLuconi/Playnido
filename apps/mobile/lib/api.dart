import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import 'models.dart';
import 'rhythm.dart';

class ApiException implements Exception {
  const ApiException(this.status, this.message);

  /// 0 cuando no se pudo llegar al servidor.
  final int status;
  final String message;

  bool get isOffline => status == 0;

  @override
  String toString() => message;
}

/// Acepta lo que escribe la persona y devuelve la dirección completa, o null si no sirve.
///
/// Sin cifrar solo se permite dentro de la red de casa: por internet la clave viajaría a la vista.
Uri? parseServer(String text) {
  var value = text.trim();
  if (value.isEmpty) return null;
  if (!value.contains('://')) {
    final host = Uri.tryParse('http://$value')?.host ?? '';
    value = '${isHomeNetwork(host) ? 'http' : 'https'}://$value';
  }
  final uri = Uri.tryParse(value);
  if (uri == null || !_host.hasMatch(uri.host) || uri.userInfo.isNotEmpty) return null;
  if (uri.scheme != 'https' && !(uri.scheme == 'http' && isHomeNetwork(uri.host))) return null;
  return Uri(scheme: uri.scheme, host: uri.host, port: uri.hasPort ? uri.port : null);
}

final _host = RegExp(r'^[a-z0-9][a-z0-9.-]*$');

bool isHomeNetwork(String host) {
  if (host == 'localhost' || host.endsWith('.local')) return true;
  final parts = host.split('.').map(int.tryParse).toList();
  if (parts.length != 4 || parts.any((part) => part == null || part < 0 || part > 255)) {
    return false;
  }
  final [a, b, ...] = parts.cast<int>();
  return a == 127 || a == 10 || (a == 192 && b == 168) || (a == 172 && b >= 16 && b <= 31);
}

class Api {
  Api(this.server, {this.token, http.Client? client, this.onExpired})
    : _client = client ?? http.Client();

  static const _timeout = Duration(seconds: 15);

  final Uri server;
  final String? token;

  /// Se llama cuando el servidor ya no reconoce la sesión.
  final void Function()? onExpired;
  final http.Client _client;

  Uri resolve(String url) => server.resolve(url);

  void close() => _client.close();

  Future<({String token, User user})> login(String email, String password) async {
    final json = await _request('POST', '/auth/token', {
      'email': email,
      'password': password,
    }) as Map<String, dynamic>;
    return (
      token: json['token'] as String,
      user: User.fromJson(json['user'] as Map<String, dynamic>),
    );
  }

  Future<User> me() async =>
      User.fromJson(await _request('GET', '/auth/me') as Map<String, dynamic>);

  Future<void> logout() => _request('POST', '/auth/logout');

  /// Lo propio y lo de otras personas que está en favoritos, listas o historial.
  Future<({List<Media> items, List<Media> saved})> library() async {
    final json = await _request('GET', '/media') as Map<String, dynamic>;
    return (
      items: _list(json['items'], Media.fromJson),
      saved: _list(json['saved'], Media.fromJson),
    );
  }

  /// Lo publicado, de lo más nuevo a lo más viejo.
  Future<MediaPage> explore({String query = '', bool following = false, String? before}) =>
      _page('/explore', {'q': query, if (following) 'following': 'true', 'before': ?before});

  /// Lo que más le puede gustar a esta cuenta y todavía no escuchó.
  Future<List<Media>> recommendations() async =>
      _list(await _request('GET', '/recommendations'), Media.fromJson);

  /// Con qué seguir después de algo: lo más parecido primero.
  Future<List<Media>> related(String id) async =>
      _list(await _request('GET', '/media/$id/related'), Media.fromJson);

  Future<String> lyrics(String id) async =>
      (await _request('GET', '/media/$id/lyrics') as Map<String, dynamic>)['text'] as String;

  Future<Rhythm> rhythm(String id) async =>
      Rhythm.fromJson(await _request('GET', '/media/$id/rhythm') as Map<String, dynamic>);

  Future<Channel> channel(String handle) async => Channel.fromJson(
    await _request('GET', '/channels/${Uri.encodeComponent(handle)}') as Map<String, dynamic>,
  );

  Future<MediaPage> channelMedia(String handle, {String? before}) =>
      _page('/channels/${Uri.encodeComponent(handle)}/media', {'before': ?before});

  Future<void> setFollow(String handle, bool follow) =>
      _request(follow ? 'PUT' : 'DELETE', '/channels/${Uri.encodeComponent(handle)}/follow');

  Future<void> report(String id, String reason) =>
      _request('POST', '/media/$id/reports', {'reason': reason});

  Future<MediaPage> _page(String path, Map<String, String> query) async {
    final url = Uri(path: path, queryParameters: query.isEmpty ? null : query);
    final json = await _request('GET', '$url') as Map<String, dynamic>;
    return (items: _list(json['items'], Media.fromJson), next: json['next'] as String?);
  }

  Future<List<Playlist>> playlists() async =>
      _list(await _request('GET', '/playlists'), Playlist.fromJson);

  /// Los ids de lo último que se escuchó, de lo más nuevo a lo más viejo.
  Future<List<String>> history() async =>
      _list(await _request('GET', '/history'), (json) => json['item_id'] as String);

  Future<PlaySource> play(String id) async =>
      PlaySource.fromJson(await _request('GET', '/media/$id/play') as Map<String, dynamic>);

  Future<void> savePosition(String id, double seconds) =>
      _request('PUT', '/media/$id/position', {'seconds': seconds});

  Future<void> addPlay(String id) => _request('POST', '/media/$id/plays');

  Future<void> edit(String id, {required String title, String artist = '', String album = ''}) =>
      _request('PATCH', '/media/$id', {'title': title, 'artist': artist, 'album': album});

  /// Con null la saca.
  Future<void> setCover(String id, List<int>? jpeg) => _send(
    jpeg == null ? 'DELETE' : 'PUT',
    server.resolve('/api/media/$id/cover'),
    file: jpeg,
  );

  Future<void> setFavorite(String id, bool favorite) =>
      _request(favorite ? 'PUT' : 'DELETE', '/media/$id/favorite');

  Future<Playlist> createPlaylist(String name) async => Playlist.fromJson(
    await _request('POST', '/playlists', {'name': name}) as Map<String, dynamic>,
  );

  Future<void> renamePlaylist(String id, String name) =>
      _request('PATCH', '/playlists/$id', {'name': name});

  Future<void> removePlaylist(String id) => _request('DELETE', '/playlists/$id');

  Future<void> addToPlaylist(String id, String itemId) =>
      _request('POST', '/playlists/$id/items', {'item_id': itemId});

  Future<void> removeFromPlaylist(String id, String itemId) =>
      _request('DELETE', '/playlists/$id/items/$itemId');

  Future<void> reorderPlaylist(String id, List<String> itemIds) =>
      _request('PUT', '/playlists/$id/order', {'item_ids': itemIds});

  /// Una lista HLS de la API, por ejemplo `/api/media/<id>/hls/master.m3u8`.
  Future<String> text(Uri url) async => utf8.decode((await _send('GET', url)).bodyBytes);

  /// Un archivo con enlace firmado. No lleva la sesión: puede estar en otro servidor.
  Future<List<int>> file(String url) async {
    final response = await _reach(() => _client.get(resolve(url)));
    if (response.statusCode != 200) throw ApiException(response.statusCode, _unknown);
    return response.bodyBytes;
  }

  static List<T> _list<T>(Object? json, T Function(Map<String, dynamic>) convert) => [
    for (final entry in json! as List) convert(entry as Map<String, dynamic>),
  ];

  Future<Object?> _request(String method, String path, [Map<String, Object?>? body]) async {
    final response = await _send(method, server.resolve('/api$path'), body: body);
    if (response.bodyBytes.isEmpty) return null;
    return jsonDecode(utf8.decode(response.bodyBytes));
  }

  Future<http.Response> _send(
    String method,
    Uri url, {
    Map<String, Object?>? body,
    List<int>? file,
  }) async {
    final response = await _reach(() async {
      final request = http.Request(method, url);
      if (token != null) request.headers['Authorization'] = 'Bearer $token';
      if (body != null) {
        request.headers['Content-Type'] = 'application/json';
        request.body = jsonEncode(body);
      }
      if (file != null) {
        request.headers['Content-Type'] = 'image/jpeg';
        request.bodyBytes = file;
      }
      return http.Response.fromStream(await _client.send(request));
    });
    if (response.statusCode < 300) return response;
    if (response.statusCode == 401 && token != null) onExpired?.call();
    throw ApiException(response.statusCode, _detail(response));
  }

  static const _unknown = 'Algo falló de nuestro lado. Probá de nuevo en un rato.';

  Future<http.Response> _reach(Future<http.Response> Function() send) async {
    try {
      return await send().timeout(_timeout);
    } on Exception {
      throw const ApiException(
        0,
        'No hay conexión con el servidor. Revisá internet y probá de nuevo.',
      );
    }
  }

  static String _detail(http.Response response) {
    if (response.statusCode == 422) return 'Revisá los datos: hay algo mal escrito.';
    try {
      final json = jsonDecode(utf8.decode(response.bodyBytes));
      if (json case {'detail': final String detail}) return detail;
    } on FormatException {
      // No contestó nuestra API, sino algo que está en el medio.
    }
    return _unknown;
  }
}
