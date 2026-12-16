# Hayward AquaLogic for Gladys Assistant

A [Gladys Assistant](https://gladysassistant.com) external integration for the
older **Hayward AquaLogic, ProLogic and Goldline** pool controllers, locally,
through an RS-485 to Wi-Fi or Ethernet converter wired on the controller's
display bus, like the Home Assistant `aqualogic` integration.

> **Developed without the hardware: feedback welcome.** The integration was
> built and tested against real bus captures (from the tests of the
> [`aqualogic`](https://github.com/swilson/aqualogic) library) and a simulated
> controller, not with a real AquaLogic. Please report what works and what does
> not on the [Gladys forum](https://community.gladysassistant.com) or in the
> [issues](https://github.com/guim31/gladys-aqualogic/issues).

## Features

- **One Pool device**:
  - water and air temperatures (°C, converted from °F when the controller is
    set so), salt level (ppm, converted from g/L);
  - **filter pump**, **lights** and **Aux 1 to 6** switches (only the aux
    checked in the configuration);
  - heater LED, pool or spa mode, "Check System" LED and status message, read
    only.
- **Commands as key presses**, like a wired display panel, sent right after the
  controller's keep-alive and confirmed by the LED. A key toggles, so nothing is
  pressed while the state is unknown or already right; three presses at most
  (a two-speed pump goes high → low → off), then an error in red.
- **Dashboard widget** _Pool_: the controller's display, readings, and up to
  four circuit buttons; every block can be hidden.
- **Scene triggers**: controller alert (Check System, with the message),
  controller unreachable (two minutes without frames), reachable again.
- **Scene action**: switch several circuits on or off at once.
- **Test the connection** action, device badge **Local** / **Unreachable**,
  texts in English, French, German and Spanish.

### Safety choices

The heater and the pool/spa valves are never commanded: the controller keeps
its thermostat and safeties, and turning the valves is left to the panel. The
menus are never navigated.

## Requirements

- Gladys Assistant 5.3.0 or later.
- An AquaLogic, ProLogic or Goldline controller with its two-line display
  panel. The recent **OmniLogic** controllers speak another protocol: see the
  OmniLogic integration of the store
  ([LM1LC3N7/gladys-omnilogic](https://github.com/LM1LC3N7/gladys-omnilogic)).
- An RS-485 converter in TCP server mode (Elfin EW11 or EE11, USR-W610,
  USR-TCP232…), set to 19200 baud, 8 data bits, no parity, 2 stop bits, wired
  on the bus where a remote display connects.

## Installation

In Gladys: **Integrations → Install from GitHub**, then
`https://github.com/guim31/gladys-aqualogic` (or install it from the store).
Enter the address and the TCP port of the converter in the Configuration tab,
click **Test the connection**, and add the Pool device from the Discovery tab.
The user documentation is in [`docs/`](docs/en.md).

## How it works

The controller drives its display panels over a half-duplex RS-485 bus at
19200 baud: it sends keep-alives several times a second, the LED states and
the text of the display, which loops through the water temperature, the air
temperature, the salt level and the alerts. The integration listens like a
panel, reads the values from the display messages, and presses keys with the
frame of a wired panel. The device is published with `should_poll: false`:
circuit changes are pushed at once, measured values at most once per interval
of the configuration (10 s to 5 min).

## Limitations

- Developed without the hardware (see above).
- Not read: chlorinator output, super chlorination, speed and power of a
  Hayward variable speed pump, heater mode.
- Some Wi-Fi converters write too late after the keep-alive and their key
  presses are lost; an Ethernet converter helps. A controller in Service or
  Timeout mode ignores the remote panels.
- One controller per integration, at a fixed address (no network discovery).

## Development

```bash
npm ci
npm run format:check
npm run lint
npm test
npx -y github:GladysAssistant/integration-store --skip-image-check .
```

The tests use the fake Gladys of the SDK (`@gladysassistant/integration-sdk/testing`)
and a simulated converter on the loopback interface (`test/helpers/fakeController.js`)
that replays the real captures of `test/fixtures/aqualogic/` or plays a live
controller answering key presses. See [`CLAUDE.md`](CLAUDE.md) for the project
rules. Releases are cut by the Release workflow (Actions → Release).

## Credits

- [aqualogic](https://github.com/swilson/aqualogic) by Sean Wilson, MIT: the
  protocol (framing, LED bits, key codes, display messages) and the bus
  captures of its tests, reused as fixtures.
- The Home Assistant
  [`aqualogic` integration](https://www.home-assistant.io/integrations/aqualogic/)
  (Apache-2.0) for the choice of sensors and switches.
- Cover: the Hayward logo from the official site (hayward.com), a trademark of
  Hayward Holdings, used to identify the compatible controllers.
- The architecture and the conformity tests follow
  [gladys-heatzy](https://github.com/guim31/gladys-heatzy) and
  [gladys-wled](https://github.com/guim31/gladys-wled).

## Disclaimer

This project is not affiliated with, endorsed or sponsored by Hayward Holdings.
"Hayward", "AquaLogic", "ProLogic", "OmniLogic" and "Goldline" are trademarks
of their owner.

## License

Apache-2.0
