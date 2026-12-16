# Hayward AquaLogic

Überwache und steuere eine ältere **Hayward AquaLogic-, ProLogic- oder
Goldline**-Poolsteuerung aus Gladys, lokal über ihren RS-485-Anzeigebus:
Wasser- und Lufttemperatur, Salzgehalt, Zustand von Filterpumpe, Beleuchtung,
Aux 1 bis 6, Heizung, Pool- oder Spa-Modus, die „Check System“-Warnung und ihre
Meldung. Filterpumpe, Beleuchtung und Zusatzkreise lassen sich aus Gladys, den
Dashboards und den Szenen schalten.

> **Ohne die Hardware entwickelt: Rückmeldungen willkommen.** Diese Integration
> wurde mit echten Busmitschnitten (aus den Tests der Bibliothek `aqualogic`,
> die Home Assistant nutzt) und einer simulierten Steuerung gebaut und getestet,
> nicht mit einer echten AquaLogic. Wenn etwas nicht wie beschrieben
> funktioniert, sag es im [Gladys-Forum](https://community.gladysassistant.com)
> oder in den [Issues](https://github.com/guim31/gladys-aqualogic/issues).

## Was du brauchst

- Gladys Assistant 5.3.0 oder neuer.
- Eine Hayward-Steuerung **AquaLogic**, **ProLogic** oder Goldline derselben
  Familie (Geräte „PL-PS“ und „AQL-PS“ mit zweizeiliger Anzeige).
- Einen **RS-485-zu-WLAN- oder Ethernet-Wandler** im TCP-Server-Modus, etwa
  Elfin EW11 oder EE11, USR-W610 oder USR-TCP232.

Die neueren **OmniLogic**-Steuerungen nutzen ein anderes Protokoll: Nimm dafür
die OmniLogic-Integration aus dem Gladys-Store.

## Den Wandler anschließen

Verbinde den Wandler mit dem RS-485-Bus der Steuerung, dort wo eine abgesetzte
Anzeige angeschlossen wird (A/+ und B/- des Busses sowie Masse; die Klemme
steht im Handbuch deiner Steuerung). Stelle die serielle Schnittstelle des
Wandlers auf **19200 Baud, 8 Datenbits, keine Parität, 2 Stoppbits** und die
Netzwerkseite auf **TCP-Server** an einem Port deiner Wahl (8899 als Standard
beim Elfin EW11). Gib dem Wandler in deinem Router eine feste IP-Adresse.

## Einrichtung

1. Installiere die Integration aus dem Gladys-Store (oder **Integrationen →
   Von GitHub installieren** mit `https://github.com/guim31/gladys-aqualogic`).
2. Gib im Tab **Konfiguration** die **Adresse des Wandlers** und den
   **TCP-Port** ein, hake die **verwendeten Zusatzkreise** an und wähle die
   Sprache der Namen.
3. Klicke auf **Verbindung testen**: Der Test zeigt die Temperaturen und die
   eingeschalteten Kreise, so wie die Steuerung sie meldet.
4. Füge im Tab **Erkennung** das Gerät **Pool** hinzu.

Das **Messintervall** legt fest, wie oft Temperaturen und Salzgehalt höchstens
an Gladys gesendet werden (standardmäßig 30 Sekunden). Änderungen der Kreise
werden immer sofort gesendet.

## Das Pool-Gerät

| Funktion         | Was sie zeigt                                          |
| ---------------- | ------------------------------------------------------ |
| Wassertemperatur | °C, die Pool- oder Spa-Temperatur der Anzeige          |
| Lufttemperatur   | °C                                                     |
| Salzgehalt       | ppm (ein Wert in g/L wird umgerechnet)                 |
| Filterpumpe      | Schalter: an, in jeder Stufe                           |
| Beleuchtung      | Lichtschalter                                          |
| Aux 1 bis Aux 6  | Schalter, nur die angehakten                           |
| Heizung          | nur lesend: die LED der Heizung                        |
| Spa-Modus        | nur lesend: 1 im Spa-Modus, 0 im Pool-Modus            |
| Systemwarnung    | nur lesend: 1, solange die „Check System“-LED leuchtet |
| Status           | „OK“ oder die „Check System“-Meldung der Anzeige       |

Ein Befehl drückt die Taste des Kreises, wie eine kabelgebundene Anzeige, und
wartet dann, bis seine LED bestätigt. Da eine Taste umschaltet, wird nichts
gedrückt, solange der Zustand des Kreises unbekannt ist oder er schon im
gewünschten Zustand ist; folgt die LED nicht, wird die Taste erneut gedrückt,
höchstens dreimal, und Gladys zeigt einen Fehler in Rot. Benenne die
Zusatzkreise in Gladys um (zum Beispiel „Aux 1“ → „Wasserfall“): Widget und
Meldungen übernehmen diese Namen.

Verzögert die Steuerung eine Änderung absichtlich (Countdown „Filter Off
35sec“ für das Nachkühlen der Heizung), wird die Taste nicht erneut gedrückt.
Ein Befehl aus dem Dashboard antwortet Gladys innerhalb von 4 Sekunden, die
übrigen Tastendrücke laufen im Hintergrund weiter. Temperaturen und Salzgehalt,
die seit 30 Minuten nicht mehr angezeigt wurden, werden nicht mehr gesendet (die
Wassertemperatur erscheint nur bei laufender Pumpe).

Heizung und Pool/Spa-Ventile sind absichtlich nur lesend: Die Steuerung behält
ihren eigenen Thermostat und ihre Sicherheiten, die Ventile bleiben am
Bedienteil.

## Dashboard

Das Widget **Pool** zeigt die Anzeige der Steuerung, wie sie gerade aussieht,
Wasser- und Lufttemperatur, Salzgehalt, Pool oder Spa, Heizung und Status, und
bis zu vier Tasten, die einen Kreis umschalten (standardmäßig Filterpumpe und
Beleuchtung). Ein eingeschalteter Kreis trägt ein Häkchen. In den Einstellungen
kannst du die Anzeige ausblenden und Zeilen und Tasten wählen.

## Szenen

### Auslöser

- **Warnung des Poolsteuergeräts (Check System)**: Die Check-System-LED ist
  angegangen; die Meldung der Anzeige (wenig Salz, kein Durchfluss…) steht in
  den Variablen.
- **Poolsteuergerät nicht erreichbar**: seit zwei Minuten keine Daten von der
  Steuerung (Wandler aus, WLAN weg, Bus unterbrochen).
- **Poolsteuergerät wieder erreichbar**: Die Daten kommen wieder an.

Eine Warnung, die beim Verbinden der Integration schon leuchtet, wird nicht
gemeldet: Nur eine neue Warnung löst den Auslöser aus.

Die Zustände des Geräts (Wassertemperatur, Filterpumpe…) stehen im üblichen
Gladys-Auslöser „Gerätezustand“ zur Verfügung.

### Aktionen

- **Poolkreise schalten**: Schaltet mehrere Kreise auf einmal ein oder aus,
  jeder Tastendruck von seiner LED bestätigt. Ausgabe: die Zahl der
  geschalteten Kreise.

### Szenenideen

- Um 23 Uhr Beleuchtung und alle Aux ausschalten.
- Bei **Warnung des Poolsteuergeräts (Check System)** die Meldung aufs Handy
  schicken.
- Wenn der Salzgehalt unter 2700 ppm fällt, eine Erinnerung zum Nachfüllen schicken.

## Fehlerbehebung

- **„antwortet nicht unter dieser Adresse und diesem Port“**: Prüfe Adresse und
  Port des Wandlers und ob er im TCP-Server-Modus ist.
- **„keine Daten vom Poolsteuergerät“**: Der Wandler antwortet, leitet aber
  nichts weiter: Prüfe die Verkabelung (A und B tauschen) und die Einstellungen
  19200 Baud, 8 Bit, keine Parität, 2 Stoppbits.
- **Ein Befehl wird nicht bestätigt**: Manche WLAN-Wandler senden zu spät nach
  dem Lebenszeichen der Steuerung; ein Ethernet- oder kabelgebundener Wandler
  hilft. Eine Steuerung im Service- oder Timeout-Modus ignoriert abgesetzte
  Anzeigen.
- Ausführliche Protokolle: Setze `LOG_LEVEL=debug` am Container der
  Integration.

## Grenzen

- Ohne die Hardware entwickelt: Die Daten stammen aus echten Mitschnitten,
  Verkabelung und Befehle sind an einer echten Steuerung nicht erprobt.
- Nur lesend: Heizung, Pool/Spa-Modus. Nicht gelesen: Leistung des
  Chlorinators, Superchlorierung, Drehzahl und Leistung einer drehzahlgeregelten
  Pumpe.
- Eine Steuerung pro Integration; der Wandler muss von Gladys aus erreichbar
  sein (keine Erkennung im Netzwerk).
- Nicht mit Hayward Holdings verbunden. Protokoll aus der Bibliothek
  `aqualogic` von Sean Wilson (MIT), die Home Assistant nutzt.
