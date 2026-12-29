import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:playnido/api.dart';
import 'package:playnido/downloads.dart';
import 'package:playnido/player/queue.dart';
import 'package:playnido/rhythm.dart';

import 'fakes.dart';

void main() {
  late FakeServer server;
  late Directory root;
  late Phone phone;

  setUp(() async {
    server = FakeServer();
    root = await Directory.systemTemp.createTemp('telefono');
    phone = Phone(server, root);
    await phone.account.open();
  });

  tearDown(() async {
    await phone.account.close(forget: false);
    await root.delete(recursive: true);
  });

  /// Cierra la app y la abre de nuevo con lo que quedó en el teléfono.
  Future<void> reopen() async {
    await phone.account.close(forget: false);
    phone = Phone(server, root);
    await phone.account.open();
  }

  group('biblioteca', () {
    test('abre sin internet con lo último que vio', () async {
      server.online = false;
      await reopen();
      expect(phone.account.library.offline, isTrue);
      expect(phone.account.library.music.map((item) => item.id), ['a', 'b', 'c']);
    });

    test('lo escuchado sin internet se manda después, aunque se cierre la app', () async {
      server.online = false;
      phone.account.library
        ..addPlay('a')
        ..addPlay('a')
        ..savePosition('v', 42);
      await settle();
      await reopen();
      expect(phone.account.library['v']!.position, 42);

      server.online = true;
      await phone.account.library.refresh();
      expect(server.sent('/a/plays'), hasLength(2));
      expect(server.sent('/v/position'), hasLength(1));
      // El servidor de prueba devuelve 0, pero lo anotado ya salió: no se manda de nuevo.
      await phone.account.library.refresh();
      expect(server.sent('/v/position'), hasLength(1));
    });

    test('una imagen nueva reemplaza a la anterior, también en el teléfono', () async {
      final library = phone.account.library;
      final covers = phone.account.covers;
      Future<void> change(List<int>? picture) => library.edit(
        library['a']!,
        title: 'Tema a',
        artist: 'Ana',
        album: '',
        picture: picture,
        removePicture: picture == null,
      );

      await change(pixel);
      final first = await covers.get(library['a']!);
      await change(pixel);
      expect(covers.ready(library['a']!), isNull);
      final second = await covers.get(library['a']!);
      expect(second!.path, isNot(first!.path));
      expect(first.existsSync(), isFalse);
      // Los datos eran los mismos, así que no se mandaron.
      expect(server.sent('PATCH'), isEmpty);

      await change(null);
      expect(library['a']!.coverUrl, isNull);
      expect(covers.ready(library['a']!), isNull);
    });

    test('un favorito que el servidor rechaza vuelve atrás', () async {
      final library = phone.account.library;
      server.failWith = 500;
      await expectLater(library.setFavorite(library['a']!, true), throwsA(isA<ApiException>()));
      expect(library['a']!.favorite, isFalse);
    });

    test('lo guardado de otras personas está en las listas pero no en Música', () async {
      server.saved = [
        {...foreign('x'), 'favorite': true},
      ];
      await phone.account.library.refresh();
      await settle();
      server.online = false;
      await reopen();
      final library = phone.account.library;
      expect(library.favorites.single.channel!.name, 'Eva de Uco');
      expect(library.music.map((item) => item.id), ['a', 'b', 'c']);
    });

    test('avisa cuando la sesión venció', () async {
      server.failWith = 401;
      await phone.account.library.refresh();
      expect(phone.expired, isTrue);
    });
  });

  group('descargas', () {
    test('la letra se guarda con la descarga y se lee sin internet', () async {
      server.items = [
        {...song('a'), 'has_lyrics': true},
      ];
      await phone.account.library.refresh();
      final item = phone.account.library['a']!;
      await phone.account.downloads.add(item);
      await settle();
      server
        ..lyrics = 'Otra'
        ..online = false;
      expect((await phone.account.lyrics.get(item)).last.text, 'Dos');
    });

    test('el ritmo se guarda con la descarga y se pide una sola vez', () async {
      server.items = [
        {...song('a'), 'has_rhythm': true},
        song('b'),
      ];
      await phone.account.library.refresh();
      final library = phone.account.library;
      await phone.account.downloads.add(library['a']!);
      await settle();
      server.online = false;
      final again = Rhythms(phone.account.api, Directory('${phone.account.folder.path}/ritmos'));
      expect((await again.get(library['a']!))!.beats, [0.5, 1, 1.5]);
      expect(await again.get(library['b']!), isNull);
    });

    test('un tema queda para escuchar sin internet', () async {
      final downloads = phone.account.downloads;
      await downloads.add(phone.account.library['a']!);
      expect(phone.transfer.started['a/tema'].toString(), startsWith('https://playnido.test/'));
      phone.transfer.progress('a', 'tema', 0.5);
      expect(downloads.state('a'), DownloadState.downloading);
      expect(downloads.progress('a'), 0.5);
      phone.transfer.done('a', 'tema');
      await settle();

      server.online = false;
      await reopen();
      expect(phone.account.downloads.state('a'), DownloadState.ready);
      await phone.account.player.playAll(phone.account.library.music);
      expect(phone.engine.loaded.single.$1.path, endsWith('/descargas/a/tema'));
      // Los otros no están descargados, así que no entran en la cola.
      expect(phone.account.player.queue.entries, hasLength(1));
    });

    test('un video baja la mejor calidad y el sonido, con listas propias', () async {
      final downloads = phone.account.downloads;
      await downloads.add(phone.account.library['v']!);
      expect(phone.transfer.started.keys, unorderedEquals(['v/audio.mp4', 'v/720p.mp4']));
      phone.transfer.done('v', 'audio.mp4');
      expect(downloads.state('v'), DownloadState.downloading);
      phone.transfer.done('v', '720p.mp4');
      expect(downloads.state('v'), DownloadState.ready);
      final folder = downloads.source('v')!.parent;
      for (final name in ['master.m3u8', '720p.m3u8', 'audio.m3u8']) {
        expect(File('${folder.path}/$name').readAsStringSync(), isNot(contains('https')));
      }
      expect(downloads.source('v', audioOnly: true)!.path, endsWith('audio.m3u8'));
    });

    test('si falla se puede reintentar, y borrar no deja nada', () async {
      final downloads = phone.account.downloads;
      final item = phone.account.library['a']!;
      await downloads.add(item);
      phone.transfer.fail('a', 'tema');
      expect(downloads.state('a'), DownloadState.failed);
      await downloads.add(item);
      expect(downloads.state('a'), DownloadState.downloading);
      await downloads.remove('a');
      expect(downloads.state('a'), isNull);
      expect(phone.transfer.cancelled, ['a', 'a']);
      expect(Directory('${phone.account.folder.path}/descargas/a').existsSync(), isFalse);
    });

    test('lo que se borra en la web también se va del teléfono', () async {
      await phone.account.downloads.add(phone.account.library['a']!);
      server.items = [song('b')];
      await phone.account.library.refresh();
      await settle();
      expect(phone.account.downloads.ids, isEmpty);
    });

    test('al cerrar sesión no queda nada de la cuenta', () async {
      await phone.account.downloads.add(phone.account.library['a']!);
      await phone.account.close(forget: true);
      expect(phone.account.folder.existsSync(), isFalse);
      expect(server.sent('POST /api/auth/logout'), hasLength(1));
      phone = Phone(server, root);
    });
  });

  group('reproductor', () {
    test('al llegar a lo último sigue con cosas parecidas, salvo que se apague', () async {
      final player = phone.account.player;
      server.related = [song('b'), foreign('x')];
      await player.playAll(phone.account.library.music);
      await settle();
      expect(server.sent('/related'), isEmpty); // Todavía falta para el final.
      await player.playAt(2);
      await settle();
      expect(player.queue.upcoming.map((entry) => entry.id), ['x']);

      player.setAutoplay(false);
      server.related = [foreign('y')];
      await player.next();
      await settle();
      expect(player.current!.id, 'x');
      expect(player.hasNext, isFalse);
      await reopen();
      expect(phone.account.library.autoplay, isFalse);
    });

    test('la sesión no sale hacia el almacenamiento', () async {
      final player = phone.account.player;
      await player.playAll(phone.account.library.videos);
      final (uri, _) = phone.engine.loaded.single;
      expect(uri.isScheme('file'), isTrue);
      final folder = File.fromUri(uri).parent;
      expect(
        File('${folder.path}/480p.m3u8').readAsStringSync(),
        contains('https://archivos.test/480p.mp4?firma=1'),
      );
      expect(player.showsVideo, isTrue);
      expect(player.qualities, [720, 480]);
    });

    test('pasa al que sigue y para al final', () async {
      final player = phone.account.player;
      await player.playAll(phone.account.library.music, item: phone.account.library['b']);
      phone.engine.finish();
      await settle();
      expect(player.current!.id, 'c');
      expect(player.wanted, isTrue);
      phone.engine.finish();
      await settle();
      expect(player.current!.id, 'c');
      expect(player.wanted, isFalse);
      // Al darle de nuevo arranca de cero.
      await player.play();
      expect(player.position.value, Duration.zero);
      expect(player.playing, isTrue);
    });

    test('cerca del final prepara lo que sigue y no lo vuelve a pedir', () async {
      final player = phone.account.player;
      await player.playAll(phone.account.library.music);
      phone.engine.run(2);
      await settle();
      expect(server.sent('/b/play'), isEmpty);
      await player.seek(const Duration(seconds: 165));
      phone.engine.run(3);
      await settle();
      expect(server.sent('/b/play'), hasLength(1));
      expect(phone.engine.prepared, hasLength(1));

      // Si cambia lo que sigue, prepara lo nuevo.
      await player.enqueue(phone.account.library['c']!, next: true);
      phone.engine.run(1);
      await settle();
      expect(phone.engine.prepared, hasLength(2));
      phone.engine.finish();
      await settle();
      expect(player.current!.id, 'c');
      expect(phone.engine.loaded.last.$1, phone.engine.prepared.last);
      expect(server.sent('/c/play'), hasLength(1));
    });

    test('se apaga al terminar el tema si se le pide, y por esa sola vez', () async {
      final player = phone.account.player;
      await player.playAll(phone.account.library.music);
      player.sleepWhenDone();
      phone.engine.finish();
      await settle();
      expect(player.current!.id, 'a');
      expect(player.wanted, isFalse);
      expect(player.sleepAtEnd, isFalse);
      await player.play();
      phone.engine.finish();
      await settle();
      expect(player.current!.id, 'b');
    });

    test('repite uno sin cargarlo de nuevo', () async {
      final player = phone.account.player..setRepeat(Repeat.one);
      await player.playAll(phone.account.library.music);
      phone.engine.finish();
      await settle();
      expect(phone.engine.loaded, hasLength(1));
      expect(player.playing, isTrue);
    });

    test('cuenta la escucha a los diez segundos y no por adelantar', () async {
      final player = phone.account.player;
      await player.playAll(phone.account.library.music);
      phone.engine.run(5);
      await player.seek(const Duration(seconds: 100));
      phone.engine.run(4);
      await settle();
      expect(server.sent('/plays'), isEmpty);
      phone.engine.run(3);
      await settle();
      expect(server.sent('/a/plays'), hasLength(1));
    });

    test('un video sigue donde quedó, también en solo audio', () async {
      server.items = [song('v', kind: 'video', position: 50)];
      await phone.account.library.refresh();
      final player = phone.account.player;
      await player.playAll(phone.account.library.videos);
      expect(phone.engine.loaded.last.$2, const Duration(seconds: 50));
      phone.engine.run(12);
      await settle();
      expect(server.sent('/v/position'), isNotEmpty);
      await player.setAudioOnly(true);
      final (uri, from) = phone.engine.loaded.last;
      expect(uri.path, endsWith('audio.m3u8'));
      expect(from, const Duration(seconds: 62));
      expect(player.showsVideo, isFalse);
    });

    test('si el enlace venció pide otro una sola vez', () async {
      final player = phone.account.player;
      await player.playAll(phone.account.library.music);
      phone.engine.run(3);
      phone.engine.breakDown();
      await settle();
      expect(phone.engine.loaded, hasLength(2));
      expect(phone.engine.loaded.last.$2, const Duration(seconds: 3));
      expect(player.error, isNull);
      phone.engine.breakDown();
      await settle();
      expect(phone.engine.loaded, hasLength(2));
      expect(player.error, isNotNull);
      expect(player.wanted, isFalse);
    });

    test('sin internet explica por qué no suena', () async {
      server.online = false;
      await phone.account.library.refresh();
      final player = phone.account.player;
      await player.playAll(phone.account.library.music, item: phone.account.library['b']);
      expect(player.error, contains('no está descargado'));
    });

    test('si otra app corta el sonido queda en pausa', () async {
      final player = phone.account.player;
      await player.playAll(phone.account.library.music);
      phone.engine.interrupt();
      expect(player.wanted, isFalse);
    });
  });
}
