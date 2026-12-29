"""Encuentra los golpes de la música, para que la pantalla se mueva con ella.

FFmpeg hace lo pesado: separa graves, medios y agudos y mide cuánto suena cada uno. Con eso se busca
cada cuánto se repiten los golpes y después dónde cae cada uno, aunque la velocidad varíe un poco.
"""

from __future__ import annotations

import json
import logging
import math
from array import array
from itertools import accumulate
from pathlib import Path

from app.config import Settings
from app.converter import ConversionError, read_levels

log = logging.getLogger("app.rhythm")

# Más largo que esto suele ser un recital o una charla: no vale lo que tarda.
MAX_SECONDS = 20 * 60
# Mediciones por segundo.
RATE = 50
# Entre 60 y 200 golpes por minuto.
SLOWEST, FASTEST = RATE, RATE * 60 // 200
# Por debajo de esto no hay un ritmo claro: una charla, o música sin pulso. En algo corto las
# coincidencias por azar son más, así que se pide más.
MIN_CLARITY = 0.15
MIN_CLARITY_SHORT = 6.0
# Cuánto cuesta alejarse de la velocidad general.
TIGHTNESS = 100.0
# Lo mínimo que tiene que crecer el sonido para contar como golpe.
MIN_ATTACK = 0.1
# El suavizado de FFmpeg los atrasa un poco.
DELAY = 0.025


def analyze(source: Path, duration: float, settings: Settings) -> str:
    """El ritmo en JSON, o vacío si no tiene uno claro. Si algo falla, queda sin ritmo."""
    if duration > MAX_SECONDS:
        return ""
    try:
        found = find_beats(read_levels(source, RATE, settings))
    except ConversionError as error:
        log.warning("No se pudo leer el ritmo: %s", error)
        return ""
    if not found:
        return ""
    beats = [round(max(0, frame / RATE - DELAY), 2) for frame, _ in found]
    return json.dumps(
        {"beats": beats, "force": [force for _, force in found]}, separators=(",", ":")
    )


def find_beats(bands: list[array[float]]) -> list[tuple[int, int]]:
    """En qué medición cae cada golpe y su fuerza, de 0 a 9."""
    length = min(map(len, bands), default=0)
    if length < RATE * 4:
        return []
    attacks = _attacks(bands, length)
    period = _period(attacks)
    if period is None:
        return []
    return _with_force(_follow(attacks, period), bands, length, period)


def _attacks(bands: list[array[float]], length: int) -> list[float]:
    """Cuánto crece el sonido en cada momento: ahí es donde se siente un golpe."""
    total = [0.0] * length
    means = [sum(band) / length for band in bands]
    for band, mean, weight in zip(bands, means, (1.4, 1.0, 0.8), strict=True):
        # Lo que casi no suena es ruido de fondo, y en logaritmo parecería importante.
        if mean < 1e-5 or mean < max(means) / 100:
            continue
        # En logaritmo, como oye el oído: así también cuentan los golpes suaves.
        levels = [math.log1p(10 * value / mean) for value in band[:length]]
        for i in range(1, length):
            growth = levels[i] - levels[i - 1]
            if growth > 0:
                total[i] += weight * growth
    # Se resta lo habitual alrededor: importa lo que sobresale.
    around = RATE // 2
    sums = [0.0, *accumulate(total)]
    result = []
    for i, value in enumerate(total):
        start, end = max(0, i - around), min(length, i + around)
        result.append(max(0.0, value - (sums[end] - sums[start]) / (end - start)))
    # Un sonido parejo crece al empezar y casi nunca más: no tiene golpes.
    if sum(value > MIN_ATTACK for value in result) < length / RATE / 2:
        return [0.0] * length
    spread = math.sqrt(sum(value * value for value in result) / length)
    return [value / spread for value in result]


def _period(attacks: list[float]) -> int | None:
    """Cada cuántas mediciones se repiten los golpes. None si no se repiten."""
    # Cada golpe puede caer entre dos mediciones: se ensancha un poco para que coincidan.
    last = len(attacks) - 1
    soft = [
        attacks[i] + 0.5 * (attacks[max(0, i - 1)] + attacks[min(last, i + 1)])
        for i in range(len(attacks))
    ]
    mean = sum(soft) / len(soft)
    soft = [value - mean for value in soft]
    power = sum(value * value for value in soft)
    if power < 1e-6:
        return None
    best, best_score, clarity = 0, 0.0, 0.0
    for lag in range(FASTEST, SLOWEST + 1):
        match = sum(map(float.__mul__, soft, soft[lag:])) / power
        # Entre dos velocidades posibles gana la más cercana a caminar rápido, 115 por minuto.
        natural = math.exp(-0.5 * (math.log2(lag * 115 / 60 / RATE) / 0.8) ** 2)
        if match * natural > best_score:
            best, best_score, clarity = lag, match * natural, match
    enough = max(MIN_CLARITY, MIN_CLARITY_SHORT / math.sqrt(len(soft)))
    return best if clarity >= enough else None


def _follow(attacks: list[float], period: int) -> list[int]:
    """El camino de golpes que mejor junta los ataques fuertes con una velocidad pareja."""
    gaps = range(max(1, period // 2), period * 2 + 1)
    costs = [TIGHTNESS * math.log(gap / period) ** 2 for gap in gaps]
    scores: list[float] = []
    previous: list[int] = []
    for i, attack in enumerate(attacks):
        best, source = 0.0, -1
        for gap, cost in zip(gaps, costs, strict=True):
            if gap > i:
                break
            score = scores[i - gap] - cost
            if score > best:
                best, source = score, i - gap
        scores.append(attack + best)
        previous.append(source)
    # Se vuelve para atrás desde el mejor final.
    tail = range(max(0, len(scores) - period * 2), len(scores))
    at = max(tail, key=scores.__getitem__)
    beats = []
    while at >= 0:
        beats.append(at)
        at = previous[at]
    return beats[::-1]


def _with_force(
    beats: list[int], bands: list[array[float]], length: int, period: int
) -> list[tuple[int, int]]:
    """La fuerza es cuánto suena alrededor de cada golpe, comparado con lo más fuerte del tema."""
    loud = []
    for beat in beats:
        end = min(length, beat + period)
        loud.append(sum(sum(band[beat:end]) for band in bands) / max(1, end - beat))
    top = sorted(loud)[int(len(loud) * 0.95)] if loud else 0.0
    if top <= 0:
        return []
    found = [
        (beat, min(9, round(9 * math.sqrt(level / top))))
        for beat, level in zip(beats, loud, strict=True)
    ]
    # Lo que casi no suena no mueve nada: el silencio del principio, por ejemplo.
    return [(beat, force) for beat, force in found if force > 1]
