import 'dart:math';

import 'package:flutter_test/flutter_test.dart';
import 'package:playnido/api.dart';
import 'package:playnido/hls.dart';
import 'package:playnido/library.dart';
import 'package:playnido/lyrics.dart';
import 'package:playnido/models.dart';
import 'package:playnido/player/queue.dart';
import 'package:playnido/player/resume.dart';
import 'package:playnido/rhythm.dart';
import 'package:playnido/ui/mood.dart';

import 'fakes.dart';

void main() {
  test('el ánimo de cada tema coincide con la web', () {
    // Los mismos valores están en `lib.test.ts`.
    String describe(String id) {
      final Mood(:colors, :move, :tempo) = Mood.of(id);
      final hex = colors.map((color) => color.toARGB32().toRadixString(16).substring(2));
      return '${hex.join(' ')} ${move.name} ${tempo.inMilliseconds}';
    }

    expect(describe('a'), '2f9c8b f08a6c f6d98a salto 1800');
    expect(describe('tema-1'), 'a8a065 6fbcb0 c4cf6a salto 3000');
    expect(describe('tema-2'), '9fcfc4 f4a98c f5dc8c vaiven 2200');
  });

  group('ritmo', () {
    test('coincide con la web', () {
      // Los mismos valores están en `lib.test.ts`.
      const rhythm = Rhythm(beats: [0.4, 0.9, 1.5], force: [8, 5, 7]);
      final (:beat, :sway, :hop, :waves) = rhythm.pulseAt(1.1);
      final values = [
        beat,
        sway,
        hop,
        for (final (:size, :glow) in waves) ...[size, glow],
      ];
      expect(
        values.map((value) => value.toStringAsFixed(4)).join(' '),
        '0.1464 -0.3148 0.5453 0.1667 0.4630 0.5833 0.3704',
      );
      expect(rhythm.pulseAt(0).beat, 0);
      expect(rhythm.pulseAt(9).sway, 0);
    });

    test('el reloj sigue entre un aviso y otro, sin saltos', () {
      var elapsed = Duration.zero;
      final clock = SmoothClock(elapsed: () => elapsed);
      clock.report(const Duration(seconds: 10), playing: true);
      elapsed = const Duration(milliseconds: 400);
      expect(clock.now, closeTo(10.4, 0.001));
      // Un aviso un poco atrasado apenas lo mueve; uno muy distinto es que adelantaron.
      clock.report(const Duration(milliseconds: 10300), playing: true);
      expect(clock.now, closeTo(10.38, 0.001));
      clock.report(const Duration(seconds: 60), playing: true);
      expect(clock.now, closeTo(60, 0.001));
      clock.report(const Duration(seconds: 61), playing: false);
      elapsed = const Duration(seconds: 9);
      expect(clock.now, closeTo(61, 0.001));
    });
  });

  group('dirección del servidor', () {
    test('completa lo que falta', () {
      expect(parseServer('192.168.0.10:8080').toString(), 'http://192.168.0.10:8080');
      expect(parseServer(' playnido.com/algo ').toString(), 'https://playnido.com');
      expect(parseServer('http://10.0.2.2:8080/').toString(), 'http://10.0.2.2:8080');
    });

    test('por internet exige https', () {
      for (final bad in [
        'http://playnido.com',
        'http://172.32.0.1',
        'http://192.168.0.1.malo.com',
        'http://yo:clave@192.168.0.1',
        'ftp://192.168.0.1',
        '',
        'no es una dirección',
      ]) {
        expect(parseServer(bad), isNull, reason: bad);
      }
    });
  });

  group('listas HLS', () {
    test('encuentra las listas y no acepta otras carpetas', () {
      expect(playlistNames(master), ['audio.m3u8', '480p.m3u8', '720p.m3u8']);
      expect(() => playlistNames('#EXTM3U\n../../sesion.m3u8'), throwsFormatException);
      expect(() => playlistNames('#EXTM3U\nhttps://malo.test/x.m3u8'), throwsFormatException);
    });

    test('para descargar deja la mejor calidad con su sonido', () {
      final best = onlyBest(master);
      expect(playlistNames(best), ['audio.m3u8', '720p.m3u8']);
      expect(best, isNot(contains('854x480')));
    });

    test('cambia el archivo por la copia', () {
      final remote = mediaPlaylist('https://archivos.test/720p.mp4?firma=1');
      expect(fileUrl(remote), 'https://archivos.test/720p.mp4?firma=1');
      final local = withFile(remote, '720p.mp4');
      expect(fileUrl(local), '720p.mp4');
      expect(local, contains('BYTERANGE="800@0"'));
    });
  });

  group('cola', () {
    List<String> ids(PlayQueue queue) => [for (final entry in queue.entries) entry.id];

    test('mezcla sin cortar lo que suena y vuelve al orden', () {
      final queue = PlayQueue.of(['a', 'b', 'c', 'd', 'e'], startId: 'c');
      final shuffled = queue.withShuffle(true, Random(4));
      expect(shuffled.current!.id, 'c');
      expect(shuffled.index, 0);
      expect(ids(shuffled).toSet(), {'a', 'b', 'c', 'd', 'e'});
      final back = shuffled.withShuffle(false);
      expect(ids(back), ['a', 'b', 'c', 'd', 'e']);
      expect(back.current!.id, 'c');
    });

    test('suma, mueve y saca', () {
      var queue = PlayQueue.of(['a', 'b', 'c']);
      queue = queue.insert(['x'], next: true).insert(['y'], next: false);
      expect(ids(queue), ['a', 'x', 'b', 'c', 'y']);
      queue = queue.move(3, 0);
      expect(ids(queue), ['a', 'y', 'x', 'b', 'c']);
      queue = queue.remove(queue.entries[2].key);
      expect(ids(queue), ['a', 'y', 'b', 'c']);
      expect(queue.remove(queue.current!.key), same(queue));
    });

    test('da la vuelta solo si se repite todo', () {
      final last = PlayQueue.of(['a', 'b'], startId: 'b');
      expect(last.neighbor(1, Repeat.off), isNull);
      expect(last.neighbor(1, Repeat.all), 0);
      expect(PlayQueue.empty.neighbor(1, Repeat.all), isNull);
    });
  });

  test('sigue donde quedó solo en videos y audios largos', () {
    Media item({double seconds = 180, double position = 60, MediaKind kind = MediaKind.audio}) =>
        Media(id: 'a', kind: kind, title: 'A', seconds: seconds, position: position);
    expect(startPosition(item()), 0);
    expect(startPosition(item(seconds: 3600)), 60);
    expect(startPosition(item(kind: MediaKind.video)), 60);
    expect(startPosition(item(kind: MediaKind.video, position: 178)), 0);
  });

  test('busca sin tildes y en cualquier orden', () {
    const items = [
      Media(id: '1', kind: MediaKind.audio, title: 'Canción del Ñandú', artist: 'Ana Pérez'),
      Media(id: '2', kind: MediaKind.audio, title: 'Otra'),
    ];
    expect(search(items, 'perez cancion').single.id, '1');
    expect(search(items, 'nandu').single.id, '1');
    expect(search(items, '  '), isEmpty);
  });

  group('letras', () {
    test('lee los tiempos, los repetidos y el desfase', () {
      final lines = parseLyrics(
        '[ti:Tema]\n[offset:+500]\n[00:10.50][01:00]Estribillo\n[00:02:00]Uno <00:02.50>dos\n',
      );
      expect(lines.map((line) => (line.at!.inMilliseconds, line.text)), [
        (1500, 'Uno dos'),
        (10000, 'Estribillo'),
        (59500, 'Estribillo'),
      ]);
      expect([0, 2, 12, 100].map((seconds) => lineAt(lines, Duration(seconds: seconds))), [
        -1,
        0,
        1,
        2,
      ]);
    });

    test('deja el texto común como está', () {
      final lines = parseLyrics('\nUna\r\n\n[Estribillo]\nDos\n');
      expect(lines.map((line) => line.text), ['Una', '', '[Estribillo]', 'Dos']);
      expect(lineAt(lines, const Duration(seconds: 50)), -1);
      expect(parseLyrics(''), isEmpty);
    });
  });
}
