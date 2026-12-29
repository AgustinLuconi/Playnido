/// Prueba la app en un Android de verdad contra un servidor de verdad.
///
/// Lo que se hace desde afuera de la app (apagar la pantalla, ir al inicio, cortar internet) lo
/// ejecuta `correr.sh`, que mira los avisos "PEDIDO" en el registro.
library;

import 'dart:async';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';
import 'package:playnido/account.dart';
import 'package:playnido/main.dart' as app;
import 'package:playnido/player/player.dart';
import 'package:playnido/ui/home_page.dart';
import 'package:playnido/ui/player_bar.dart';

const _server = String.fromEnvironment('E2E_SERVER');
const _email = String.fromEnvironment('E2E_EMAIL');
const _password = String.fromEnvironment('E2E_PASSWORD');

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  binding.framePolicy = LiveTestWidgetsFlutterBindingFramePolicy.fullyLive;

  testWidgets('escuchar, apagar la pantalla, descargar y ver flotando', (tester) async {
    // Con la app fuera de la vista no se dibuja, así que se espera sin pedir cuadros.
    Future<void> wait([int milliseconds = 300]) =>
        Future<void>.delayed(Duration(milliseconds: milliseconds));

    Future<void> until(String what, bool Function() ready, {int seconds = 40}) async {
      final limit = DateTime.now().add(Duration(seconds: seconds));
      while (!ready()) {
        if (DateTime.now().isAfter(limit)) fail('No pasó a tiempo: $what');
        await wait();
      }
    }

    // `correr.sh` deja este archivo cuando terminó lo que se le pidió.
    final done = File('${(await getApplicationSupportDirectory()).path}/hecho');

    Future<void> ask(String action) async {
      if (done.existsSync()) done.deleteSync();
      // Por fuera de la prueba, que se guarda lo impreso: así llega al registro de Android.
      Zone.root.print('PEDIDO $action');
      await until('se cumple "$action"', done.existsSync, seconds: 90);
      await wait(1000);
    }

    Future<void> tap(Finder finder) async {
      await until('aparece $finder', () => finder.evaluate().isNotEmpty);
      await wait(600);
      await tester.tap(finder.last);
      await wait(600);
    }

    await app.main();
    await until('pantalla de ingreso', () => find.text('Entrar').evaluate().isNotEmpty);
    await tester.enterText(find.byKey(const Key('servidor')), _server);
    await tester.enterText(find.byKey(const Key('email')), _email);
    await tester.enterText(find.byKey(const Key('clave')), _password);
    await tester.testTextInput.receiveAction(TextInputAction.done);

    await until('biblioteca', () => find.text('Primer tema').evaluate().isNotEmpty);
    final Account account = tester.widget<HomePage>(find.byType(HomePage)).account;
    final player = account.player;
    int position() => player.position.value.inMilliseconds;

    Future<void> untilPlaying(String what) async {
      final from = position();
      await until(
        '$what (error: ${player.error})',
        () => player.playing && position() > from + 1500,
      );
    }

    // Suena y sigue sonando con la pantalla apagada, y pasa sola al tema siguiente.
    await tap(find.text('Primer tema'));
    await untilPlaying('suena el primer tema');
    await ask('foto musica');
    void trace() {
      final Player(:playing, :wanted, :loading, :starting) = player;
      Zone.root.print(
        'ESTADO ${position()} suena=$playing quiere=$wanted carga=$loading arranca=$starting',
      );
    }

    player.addListener(trace);
    await ask('apagar');
    player.removeListener(trace);
    await until('la app deja de verse', () => binding.lifecycleState != AppLifecycleState.resumed);
    final asleep = position();
    await wait(6000);
    expect(player.current!.title, 'Primer tema');
    expect(position() - asleep, greaterThan(4000), reason: 'se cortó con la pantalla apagada');
    // Lo que sigue se prepara antes del final: casi no tiene que haber silencio.
    final silence = Stopwatch();
    void listen() {
      player.playing ? silence.stop() : silence.start();
    }

    await player.seek(player.duration - const Duration(seconds: 10));
    await untilPlaying('sigue cerca del final');
    player.addListener(listen);
    await until('pasa al segundo', () => player.current!.title == 'Segundo tema');
    await untilPlaying('suena el segundo con la pantalla apagada');
    player.removeListener(listen);
    Zone.root.print('SILENCIO ${silence.elapsedMilliseconds} ms');
    expect(silence.elapsedMilliseconds, lessThan(2000));

    // Los botones de los auriculares o de la pantalla bloqueada.
    await ask('pausa');
    await until('pausa desde afuera', () => !player.playing);
    await ask('sigue');
    await untilPlaying('sigue desde afuera');
    await ask('prender');
    await ask('desbloquear');
    await until('vuelve', () => binding.lifecycleState == AppLifecycleState.resumed);
    await ask('abrir avisos');
    await ask('foto controles');
    await ask('cerrar avisos');

    // Este tiene tapa propia.
    await tap(find.text('Segundo tema'));
    await ask('foto sonando con tapa');
    await ask('prender animaciones');
    await ask('foto en movimiento 1');
    await ask('foto en movimiento 2');
    await ask('apagar animaciones');
    await tap(find.byTooltip('Volver a la biblioteca'));

    // Una imagen propia, elegida entre las fotos del teléfono.
    await player.pause();
    String? cover() =>
        account.library.music.firstWhere((item) => item.title == 'Primer tema').coverUrl;
    Future<void> edit() async {
      await tap(find.byTooltip('Más opciones para Primer tema'));
      await tap(find.text('Editar datos e imagen'));
    }

    expect(cover(), isNull);
    await edit();
    await tap(find.text('Cambiar imagen'));
    await ask('elegir foto');
    await until('llega la foto', () => find.text('Quitar imagen').evaluate().isNotEmpty);
    await ask('foto editar');
    await tap(find.text('Guardar'));
    await until('se guarda', () => cover() != null);
    await ask('foto musica con imagen');
    await edit();
    await tap(find.text('Quitar imagen'));
    await tap(find.text('Guardar'));
    await until('vuelve su pájaro', () => cover() == null);

    // Descarga un tema y un video.
    final song = account.library.music.firstWhere((item) => item.title == 'Primer tema');
    final video = account.library.videos.single;
    await account.downloads.add(song);
    await account.downloads.add(video);
    await until(
      'termina de descargar',
      () => account.downloads.isReady(song.id) && account.downloads.isReady(video.id),
      seconds: 90,
    );

    // Lo que publicó otra persona.
    await tap(find.text('Explorar'));
    await tap(find.text('Vals de Eva'));
    await untilPlaying('suena lo publicado por otra persona');
    await ask('foto explorar');

    // La letra acompaña a la música.
    await tap(find.text('Vals de Eva'));
    await ask('foto sonando');
    await ask('prender animaciones');
    await ask('foto en movimiento 3');
    await ask('foto en movimiento 4');
    await ask('apagar animaciones');
    await tap(find.byTooltip('Temporizador'));
    await ask('foto temporizador');
    await tap(find.text('En 30 minutos'));
    await until('queda puesto', () => player.sleepAt != null);
    player.cancelSleep();
    await tap(find.byTooltip('Letra'));
    await tap(find.text('da vueltas en el patio'));
    await until('la letra lleva a esa parte', () => position() >= 60000);
    await ask('foto letra');
    await tap(find.byTooltip('Volver a la biblioteca'));

    // Al salir con el botón atrás sigue sonando, y al volver está todo como estaba.
    await ask('atras');
    await until('se va', () => binding.lifecycleState != AppLifecycleState.resumed);
    await player.next();
    await player.previous();
    await untilPlaying('sigue después de salir');
    await ask('volver');
    await until('vuelve', () => binding.lifecycleState == AppLifecycleState.resumed);

    await tap(find.text('Listas'));
    await ask('foto listas');
    await ask('modo oscuro');
    await ask('foto listas oscuro');
    await ask('modo claro');

    // El video se ve, cambia de calidad y queda flotando al ir al inicio.
    await account.downloads.remove(video.id);
    await tap(find.text('Videos'));
    await tap(find.text('Un video'));
    await untilPlaying('se ve el video desde el servidor');
    expect(player.videoSize.height, greaterThan(0));
    await until('ofrece calidades', () => player.qualities.length == 2);
    await player.setQuality(480);
    await until('baja a 480', () => player.videoSize.height == 480);
    await untilPlaying('sigue en 480');
    await ask('foto video');
    final floating = tester
        .widget<FloatingScope>(find.byType(FloatingScope, skipOffstage: false))
        .floating;
    await ask('inicio');
    await until('queda flotando', () => floating.active.value);
    await untilPlaying('sigue en la ventana flotante');
    await ask('foto flotante');
    await ask('volver');
    await until('deja de flotar', () => !floating.active.value);
    await until('vuelve', () => binding.lifecycleState == AppLifecycleState.resumed);

    // Solo audio.
    await player.setAudioOnly(true);
    await untilPlaying('solo audio');
    expect(player.showsVideo, isFalse);
    await player.setAudioOnly(false);

    // Sin internet, lo descargado se reproduce igual.
    await account.downloads.add(video);
    await until('baja de nuevo', () => account.downloads.isReady(video.id), seconds: 90);
    await player.stop();
    await ask('cortar internet');
    await account.library.refresh();
    expect(account.library.offline, isTrue);
    await player.playAll([song]);
    await untilPlaying('la música descargada');
    await player.playAll([video]);
    await untilPlaying('el video descargado');
    expect(player.videoSize.height, 720);
    await ask('foto sin internet');

    // Lo que se vio sin internet llega al servidor cuando vuelve.
    await player.pause();
    await ask('volver internet');
    for (var i = 0; i < 20 && account.library.offline; i++) {
      await wait(1000);
      await account.library.refresh();
    }
    expect(account.library.offline, isFalse);
    expect(account.library[video.id]!.position, greaterThan(1));
  });
}
