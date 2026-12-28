import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:playnido/api.dart';
import 'package:playnido/downloads.dart';
import 'package:playnido/ui/home_page.dart';
import 'package:playnido/ui/login_page.dart';
import 'package:playnido/ui/theme.dart';

import 'fakes.dart';

void main() {
  late FakeServer server;
  late Directory root;
  late Phone phone;

  Widget app(Widget home) => MaterialApp(theme: buildTheme(Brightness.light), home: home);

  /// El disco es de verdad y las pantallas usan un tiempo simulado: hay que avanzar los dos.
  Future<void> advance(WidgetTester tester) async {
    for (var i = 0; i < 30; i++) {
      await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 5)));
      await tester.pump(const Duration(milliseconds: 50));
    }
  }

  /// Espera a que pase algo que depende del disco, que a veces tarda más.
  Future<void> waitFor(WidgetTester tester, bool Function() ready) async {
    for (var i = 0; i < 40 && !ready(); i++) {
      await advance(tester);
    }
  }

  /// Abre la biblioteca.
  Future<void> open(WidgetTester tester) async {
    tester.view.physicalSize = const Size(1080, 2340);
    tester.view.devicePixelRatio = 2.75;
    addTearDown(tester.view.reset);
    server = FakeServer();
    await tester.runAsync(() async {
      root = await Directory.systemTemp.createTemp('telefono');
      phone = Phone(server, root);
      await phone.account.open();
    });
    await tester.pumpWidget(app(HomePage(account: phone.account, onLogout: () async {})));
  }

  Future<void> tapAndWait(WidgetTester tester, Finder finder) async {
    await waitFor(tester, () => finder.evaluate().isNotEmpty);
    await tester.tap(finder);
    await advance(tester);
  }

  testWidgets('entrar valida los datos y muestra lo que dice el servidor', (tester) async {
    Uri? used;
    await tester.pumpWidget(
      app(
        LoginPage(
          onLogin: (server, email, password) async {
            used = server;
            throw const ApiException(401, 'El email o la contraseña no coinciden.');
          },
        ),
      ),
    );
    await tester.enterText(find.byKey(const Key('servidor')), 'http://playnido.com');
    await tester.enterText(find.byKey(const Key('email')), 'ana@test.com');
    await tester.enterText(find.byKey(const Key('clave')), 'una-clave-larga');
    await tester.tap(find.text('Entrar'));
    await tester.pump();
    expect(find.textContaining('https'), findsOneWidget);
    expect(used, isNull);

    await tester.enterText(find.byKey(const Key('servidor')), '192.168.0.10:8080');
    await tester.tap(find.text('Entrar'));
    await tester.pump();
    expect(used.toString(), 'http://192.168.0.10:8080');
    expect(find.text('El email o la contraseña no coinciden.'), findsOneWidget);
  });

  testWidgets('tocar un tema lo hace sonar y abre sus controles', (tester) async {
    await open(tester);
    await tapAndWait(tester, find.text('Tema b'));
    expect(phone.account.player.current!.id, 'b');
    expect(find.byTooltip('Pausar'), findsOneWidget);

    await tapAndWait(tester, find.text('Tema b').last);
    expect(find.byTooltip('Mezclar'), findsOneWidget);
    await tapAndWait(tester, find.byTooltip('Lo que sigue'));
    expect(find.text('Tema c'), findsWidgets);
  });

  testWidgets('un video abre su pantalla y se pasa a solo audio', (tester) async {
    await open(tester);
    await tapAndWait(tester, find.text('Videos'));
    await tapAndWait(tester, find.text('Tema v'));
    await waitFor(tester, () => find.byTooltip('Calidad').evaluate().isNotEmpty);
    expect(find.byTooltip('Calidad'), findsOneWidget);
    await tapAndWait(tester, find.byTooltip('Solo audio'));
    expect(find.byTooltip('Ver el video'), findsOneWidget);
    await waitFor(tester, () => phone.engine.loaded.length > 1);
    expect(phone.engine.loaded.last.$1.path, endsWith('audio.m3u8'));
  });

  testWidgets('se descarga desde el menú y aparece en Descargas', (tester) async {
    await open(tester);
    await tapAndWait(tester, find.byTooltip('Más opciones para Tema a'));
    await tapAndWait(tester, find.text('Descargar'));
    await waitFor(tester, () => phone.transfer.started.containsKey('a/tema'));
    phone.transfer.done('a', 'tema');
    await waitFor(tester, () => phone.account.downloads.state('a') == DownloadState.ready);
    expect(phone.account.downloads.state('a'), DownloadState.ready);

    await tapAndWait(tester, find.text('Listas'));
    await tapAndWait(tester, find.text('Descargas'));
    expect(find.text('Tema a'), findsOneWidget);
    expect(find.text('Tema b'), findsNothing);
  });

  testWidgets('la cuenta dice quién entró y pregunta antes de salir', (tester) async {
    await open(tester);
    await tapAndWait(tester, find.byTooltip('Tu cuenta'));
    expect(find.text('ana@test.com'), findsOneWidget);
    // El canal se creó en la web después de entrar en el teléfono.
    expect(phone.account.user.value.handle, 'ana');
    await tapAndWait(tester, find.text('Cerrar sesión'));
    expect(find.text('¿Cerrar sesión?'), findsOneWidget);
  });

  testWidgets('las listas entran con letra grande y se abren', (tester) async {
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await open(tester);
    server.playlists = [
      {
        'id': 'l1',
        'name': 'Asado',
        'item_ids': ['a', 'b', 'c', 'v'],
      },
    ];
    await tester.runAsync(phone.account.library.refresh);
    await tester.pump();
    await tapAndWait(tester, find.text('Listas'));
    await tester.scrollUntilVisible(
      find.text('Asado'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.ensureVisible(find.text('Asado'));
    await tester.pump();
    await tapAndWait(tester, find.text('Asado'));
    expect(find.text('4 temas'), findsOneWidget);
    expect(find.text('Tema a'), findsOneWidget);
  });

  testWidgets('crea una lista y le agrega un tema', (tester) async {
    await open(tester);
    await tapAndWait(tester, find.byTooltip('Más opciones para Tema c'));
    await tapAndWait(tester, find.text('Agregar a una lista'));
    await tapAndWait(tester, find.text('Lista nueva'));
    await tester.enterText(find.widgetWithText(TextField, 'Nombre'), 'Para manejar');
    await tapAndWait(tester, find.text('Crear'));
    expect(phone.account.library.playlists.single.itemIds, ['c']);
    expect(server.sent('POST /api/playlists/l1/items'), hasLength(1));
  });

  testWidgets('busca en toda la biblioteca y avisa si no hay conexión', (tester) async {
    await open(tester);
    await tester.enterText(find.byType(TextField), 'tema v');
    await tester.pump();
    expect(find.text('Tema v'), findsOneWidget);
    expect(find.text('Tema a'), findsNothing);

    server.online = false;
    await tester.runAsync(phone.account.library.refresh);
    await tester.pump();
    expect(find.textContaining('Sin conexión'), findsOneWidget);
  });

  testWidgets('explora, sigue un canal y descarga algo de otra persona', (tester) async {
    await open(tester);
    server.public = [foreign('x'), foreign('y')];
    await tapAndWait(tester, find.text('Explorar'));
    expect(server.sent('GET /api/recommendations'), hasLength(1));
    expect(find.text('Tema x'), findsOneWidget);
    await tapAndWait(tester, find.text('Lo nuevo'));
    expect(find.text('Tema x'), findsOneWidget);
    expect(find.text('Tema y'), findsOneWidget); // Vino en la segunda página.
    await tapAndWait(tester, find.text('Tema y'));
    expect(phone.account.player.current!.id, 'y');

    await tapAndWait(tester, find.byTooltip('Más opciones para Tema x'));
    await tapAndWait(tester, find.text('Descargar'));
    expect(server.sent('PUT /api/media/x/favorite'), hasLength(1));
    expect(phone.account.library.favorites.single.id, 'x');
    expect(phone.account.library.music.map((item) => item.id), isNot(contains('x')));

    await tapAndWait(tester, find.byTooltip('Más opciones para Tema x'));
    await tapAndWait(tester, find.text('Detalles y licencia'));
    expect(find.textContaining('De Eva Gómez, con licencia Creative Commons BY'), findsOneWidget);
    await tester.tapAt(const Offset(10, 10));
    await advance(tester);

    await tapAndWait(tester, find.byTooltip('Más opciones para Tema x'));
    await tapAndWait(tester, find.text('Ver el canal de Eva de Uco'));
    expect(find.text('@eva, 3 seguidores'), findsOneWidget);
    await tapAndWait(tester, find.text('Seguir'));
    expect(find.text('Siguiendo'), findsOneWidget);
  });

  testWidgets('la letra acompaña y tocar una línea lleva ahí', (tester) async {
    await open(tester);
    server.items = [
      {...song('a'), 'has_lyrics': true},
      song('b'),
    ];
    await tester.runAsync(phone.account.library.refresh);
    await tester.pump();
    await tapAndWait(tester, find.text('Tema a'));
    await tapAndWait(tester, find.text('Tema a').last);
    await tapAndWait(tester, find.byTooltip('Letra'));
    await tapAndWait(tester, find.text('Dos'));
    expect(phone.account.player.position.value, const Duration(seconds: 20));
    await tapAndWait(tester, find.byTooltip('Cerrar la letra'));
    expect(find.text('Dos'), findsNothing);
    // Lo que no tiene letra no muestra el botón.
    await tapAndWait(tester, find.byTooltip('Siguiente').last);
    expect(find.byTooltip('Letra'), findsNothing);
  });

  testWidgets('cambia el título y la imagen de un tema', (tester) async {
    const system = MethodChannel('app/sistema');
    final messenger = tester.binding.defaultBinaryMessenger;
    messenger.setMockMethodCallHandler(
      system,
      (call) async => call.method == 'elegirImagen' ? pixel : null,
    );
    addTearDown(() => messenger.setMockMethodCallHandler(system, null));
    await open(tester);
    await tapAndWait(tester, find.byTooltip('Más opciones para Tema a'));
    await tapAndWait(tester, find.text('Editar datos e imagen'));
    expect(find.text('Quitar imagen'), findsNothing);
    await tapAndWait(tester, find.text('Cambiar imagen'));
    expect(find.bySemanticsLabel('La imagen elegida'), findsOneWidget);
    await tester.enterText(find.widgetWithText(TextField, 'Título'), 'Zamba nueva');
    await tapAndWait(tester, find.text('Guardar'));
    await waitFor(tester, () => find.text('Guardar').evaluate().isEmpty);
    expect(find.text('Zamba nueva'), findsOneWidget);
    expect(server.sent('PUT /api/media/a/cover'), hasLength(1));
    expect(phone.account.library['a']!.coverUrl, isNotNull);
  });

  testWidgets('el temporizador baja el volumen y apaga', (tester) async {
    await open(tester);
    await tapAndWait(tester, find.text('Tema a'));
    await tapAndWait(tester, find.text('Tema a').last);
    await tapAndWait(tester, find.byTooltip('Temporizador'));
    await tapAndWait(tester, find.text('En 15 minutos'));
    expect(find.textContaining('Hasta las'), findsOneWidget);
    final player = phone.account.player;
    await tester.pump(const Duration(minutes: 14, seconds: 40));
    expect(phone.engine.volumes, isEmpty);
    expect(player.playing, isTrue);
    for (var i = 0; i < 80; i++) {
      await tester.pump(const Duration(milliseconds: 250));
    }
    expect(player.playing, isFalse);
    expect(phone.engine.volumes.reduce((a, b) => a < b ? a : b), lessThan(0.1));
    expect(phone.engine.volumes.last, 1);
    expect(find.text('Dormir'), findsOneWidget);
  });
}
