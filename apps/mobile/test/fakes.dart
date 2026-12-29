import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:playnido/account.dart';
import 'package:playnido/api.dart';
import 'package:playnido/downloads.dart';
import 'package:playnido/models.dart';
import 'package:playnido/player/engine.dart';

const master = '''
#EXTM3U
#EXT-X-VERSION:7
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="Audio",DEFAULT=YES,CHANNELS="2",URI="audio.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=900000,RESOLUTION=854x480,CODECS="avc1.4d4028,mp4a.40.2",AUDIO="audio"
480p.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=1280x720,CODECS="avc1.4d4028,mp4a.40.2",AUDIO="audio"
720p.m3u8
''';

String mediaPlaylist(String url) =>
    '''
#EXTM3U
#EXT-X-MAP:URI="$url",BYTERANGE="800@0"
#EXTINF:6.0,
#EXT-X-BYTERANGE:5000@800
$url
#EXTINF:6.0,
#EXT-X-BYTERANGE:5000@5800
$url
#EXT-X-ENDLIST
''';

Map<String, Object?> song(
  String id, {
  double seconds = 180,
  String kind = 'audio',
  double position = 0,
}) => {
  'id': id,
  'kind': kind,
  'title': 'Tema $id',
  'artist': 'Ana',
  'album': null,
  'duration_seconds': seconds,
  'status': 'ready',
  'progress': 100,
  'position_seconds': position,
  'favorite': false,
  'cover_url': null,
};

/// Algo que publicó otra persona.
Map<String, Object?> foreign(String id) => {
  ...song(id),
  'mine': false,
  'channel': {'handle': 'eva', 'name': 'Eva de Uco'},
  'license': 'cc_by',
  'license_author': 'Eva Gómez',
  'license_source_url': 'https://origen.test/$id',
};

/// Una imagen de un punto.
final pixel = base64Decode(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
);

/// Un servidor de mentira que anota lo que le piden.
class FakeServer {
  List<Map<String, Object?>> items = [song('a'), song('b'), song('c'), song('v', kind: 'video')];
  List<Map<String, Object?>> saved = [];
  List<Map<String, Object?>> public = [];
  List<Map<String, Object?>> related = [];
  String lyrics = '[00:01.00]Uno\n[00:20.00]Dos';
  Map<String, Object?> rhythm = {
    'beats': [0.5, 1, 1.5],
    'force': [9, 5, 9],
  };
  List<Map<String, Object?>> playlists = [];
  bool online = true;
  int? failWith;
  final requests = <String>[];
  final bodies = <Object?>[];
  final headers = <Map<String, String>>[];

  late final client = MockClient((request) async {
    if (!online) throw const SocketException('sin red');
    requests.add('${request.method} ${request.url.path}');
    final isPicture = request.headers['Content-Type'] == 'image/jpeg';
    bodies.add(
      request.bodyBytes.isEmpty
          ? null
          : isPicture
          ? request.bodyBytes
          : jsonDecode(request.body),
    );
    headers.add(request.headers);
    if (failWith != null) return _json({'detail': 'No se pudo.'}, failWith!);
    final path = request.url.path;
    if (path.endsWith('master.m3u8')) return http.Response(master, 200);
    if (path.endsWith('.m3u8')) {
      final name = request.url.pathSegments.last.split('.').first;
      return http.Response(mediaPlaylist('https://archivos.test/$name.mp4?firma=1'), 200);
    }
    if (path == '/api/media/v/play') {
      return _json({
        'type': 'hls',
        'url': '/api/media/v/hls/master.m3u8',
        'audio_url': '/api/media/v/hls/audio.m3u8',
      });
    }
    if (path.endsWith('/play')) {
      return _json({'type': 'file', 'url': '$path/archivo?firma=1', 'audio_url': null});
    }
    if (request.method == 'GET') {
      return switch (path) {
        '/api/media' => _json({'items': items, 'saved': saved}),
        '/api/recommendations' => _json(public.reversed.toList()),
        _ when path.endsWith('/related') => _json(related),
        _ when path.endsWith('/rhythm') => _json(rhythm),
        _ when path.endsWith('/lyrics') => _json({'text': lyrics}),
        '/api/explore' || '/api/channels/eva/media' => _json({
          // De a una, para probar que siga pidiendo.
          'items': public
              .skip(int.parse(request.url.queryParameters['before'] ?? '0'))
              .take(1)
              .toList(),
          'next': switch (int.parse(request.url.queryParameters['before'] ?? '0') + 1) {
            final next when next < public.length => '$next',
            _ => null,
          },
        }),
        '/api/channels/eva' => _json({
          'handle': 'eva',
          'name': 'Eva de Uco',
          'bio': 'Valses.',
          'followers': 3,
          'following': requests.contains('PUT /api/channels/eva/follow'),
          'mine': false,
        }),
        '/api/auth/me' => _json({
          'id': 'u1',
          'email': 'ana@test.com',
          'name': 'Ana',
          'handle': 'ana',
        }),
        '/api/playlists' => _json(playlists),
        '/api/history' => _json(<Object>[]),
        _ when path.startsWith('/archivos/') => http.Response.bytes(pixel, 200),
        _ => http.Response('', 404),
      };
    }
    if (path == '/api/auth/token') {
      return _json({
        'token': 'secreto',
        'user': {'id': 'u1', 'email': 'ana@test.com', 'name': 'Ana'},
      });
    }
    if (request.method == 'POST' && path == '/api/playlists') {
      return _json({
        'id': 'l1',
        'name': (bodies.last! as Map)['name'],
        'item_ids': <String>[],
      }, 201);
    }
    if (RegExp(r'^/api/media/(\w+)(/cover)?$').firstMatch(path) case final match?) {
      final changes = match[2] == null
          ? (bodies.last! as Map).cast<String, Object?>()
          : {'cover_url': isPicture ? '/archivos/cover-${requests.length}.jpg?firma=1' : null};
      items = items.map((item) => item['id'] == match[1] ? {...item, ...changes} : item).toList();
    }
    return http.Response('', 204);
  });

  static http.Response _json(Object value, [int status = 200]) =>
      http.Response.bytes(utf8.encode(jsonEncode(value)), status);

  Iterable<String> sent(String part) => requests.where((request) => request.contains(part));
}

class FakeEngine implements Engine {
  @override
  final state = ValueNotifier(const EngineState());
  final loaded = <(Uri, Duration)>[];
  final volumes = <double>[];
  final prepared = <Uri>[];
  bool fails = false;

  @override
  Future<void> load(Uri source, Duration from) async {
    loaded.add((source, from));
    if (fails) throw StateError('no se puede leer');
    _set(position: from, playing: true);
  }

  void _set({Duration? position, bool? playing, bool completed = false, bool failed = false}) =>
      state.value = EngineState(
        position: position ?? state.value.position,
        playing: playing ?? state.value.playing,
        completed: completed,
        failed: failed,
        duration: const Duration(minutes: 3),
        size: const Size(1280, 720),
      );

  /// Hace pasar el tiempo como lo cuenta el reproductor.
  void run(int seconds) {
    for (var i = 0; i < seconds; i++) {
      _set(position: state.value.position + const Duration(seconds: 1));
    }
  }

  void finish() => _set(playing: false, completed: true);
  void breakDown() => _set(playing: false, failed: true);
  void interrupt() => _set(playing: false);

  @override
  void prepare(Uri source) => prepared.add(source);
  @override
  Future<void> play() async => _set(playing: true);
  @override
  Future<void> pause() async => _set(playing: false);
  @override
  Future<void> seek(Duration position) async => _set(position: position);
  @override
  Future<void> setVolume(double volume) async => volumes.add(volume);
  @override
  Future<void> unload() async => state.value = const EngineState();
  @override
  Future<List<int>> qualities() async => [720, 480];
  @override
  Future<void> setQuality(int? height) async {}
  @override
  Widget view() => const SizedBox.expand();
  @override
  void dispose() {}
}

class FakeTransfer implements Transfer {
  final _updates = StreamController<TransferUpdate>.broadcast(sync: true);
  final started = <String, Uri>{};
  final cancelled = <String>[];

  @override
  Stream<TransferUpdate> get updates => _updates.stream;
  @override
  Future<void> resume() async {}
  @override
  Future<bool> start(String itemId, String file, Uri url) async {
    started['$itemId/$file'] = url;
    return true;
  }

  @override
  Future<void> cancel(String itemId, Iterable<String> files) async => cancelled.add(itemId);

  void progress(String itemId, String file, double progress) =>
      _updates.add(TransferUpdate(itemId, file, progress: progress));
  void done(String itemId, String file) => _updates.add(TransferUpdate(itemId, file, done: true));
  void fail(String itemId, String file) => _updates.add(TransferUpdate(itemId, file, failed: true));
}

/// Una cuenta con todo de mentira menos el disco.
class Phone {
  Phone(this.server, this.root) {
    account = Account(
      Session(
        server: Uri.parse('https://playnido.test'),
        token: 'secreto',
        user: const User(id: 'u1', email: 'ana@test.com', name: 'Ana'),
      ),
      support: root,
      temporary: Directory('${root.path}/tmp'),
      onExpired: () => expired = true,
      api: Api(
        Uri.parse('https://playnido.test'),
        token: 'secreto',
        client: server.client,
        onExpired: () => expired = true,
      ),
      engine: engine,
      transfer: transfer,
    );
  }

  final FakeServer server;
  final Directory root;
  final engine = FakeEngine();
  final transfer = FakeTransfer();
  late final Account account;
  bool expired = false;
}

/// Deja terminar lo que quedó pendiente, incluido lo que se escribe en el disco.
Future<void> settle() => Future<void>.delayed(const Duration(milliseconds: 60));
