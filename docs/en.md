# Hayward AquaLogic

Follow and control an older **Hayward AquaLogic, ProLogic or Goldline** pool
controller from Gladys, locally, through its RS-485 display bus: water and air
temperatures, salt level, the state of the filter pump, lights, Aux 1 to 6,
heater, pool or spa mode, the "Check System" alert and its message. The filter
pump, the lights and the aux circuits can be switched from Gladys, its
dashboards and its scenes.

> **Developed without the hardware: feedback welcome.** This integration was
> built and tested against real bus captures (from the tests of the `aqualogic`
> library that Home Assistant uses) and a simulated controller, not with a real
> AquaLogic. If something does not work as described, say so on the
> [Gladys forum](https://community.gladysassistant.com) or in the
> [issues](https://github.com/guim31/gladys-aqualogic/issues).

## What you need

- Gladys Assistant 5.3.0 or later.
- A Hayward **AquaLogic**, **ProLogic** or Goldline controller of the same
  family (the "PL-PS" and "AQL-PS" units, with a two-line display panel).
- An **RS-485 to Wi-Fi or Ethernet converter** in TCP server mode, such as the
  Elfin EW11 or EE11, USR-W610 or USR-TCP232.

The recent **OmniLogic** controllers use another protocol: use the OmniLogic
integration of the Gladys store instead.

## Wiring the converter

Wire the converter to the RS-485 bus of the controller, where a remote display
panel connects (A/+ and B/- of the bus, and ground; see the manual of your
controller for the terminal). Set the serial port of the converter to
**19200 baud, 8 data bits, no parity, 2 stop bits**, and its network side to
**TCP server** on a port of your choice (8899 by default on the Elfin EW11).
Give the converter a fixed IP address in your router.

## Set up

1. Install the integration from the Gladys store (or **Integrations → Install
   from GitHub** with `https://github.com/guim31/gladys-aqualogic`).
2. In its **Configuration** tab, enter the **converter address** and the
   **TCP port**, check the **auxiliary circuits used**, and choose the language
   of the names.
3. Click **Test the connection**: it shows the temperatures and the circuits
   that are on, as the controller reports them.
4. In the **Discovery** tab, add the **Pool** device.

The **measurement interval** sets how often the temperatures and the salt level
are sent to Gladys at most (30 seconds by default). Changes of the circuits are
always sent at once.

## The pool device

| Feature           | What it shows                                      |
| ----------------- | -------------------------------------------------- |
| Water temperature | °C, the pool or spa temperature of the display     |
| Air temperature   | °C                                                 |
| Salt level        | ppm (a reading in g/L is converted)                |
| Filter pump       | switch: on, at either speed                        |
| Lights            | light switch                                       |
| Aux 1 to Aux 6    | switches, only the checked ones                    |
| Heater            | read only: the heater LED                          |
| Spa mode          | read only: 1 in spa mode, 0 in pool mode           |
| Check system      | read only: 1 while the "Check System" LED is on    |
| Status            | "OK", or the "Check System" message of the display |

A command presses the key of the circuit, as a wired panel does, then waits for
its LED to confirm. Since a key toggles, nothing is pressed while the state of
the circuit is unknown, nor when it is already in the requested state; when the
LED does not follow, the key is pressed again, three times at most, and Gladys
shows an error in red. Rename the aux circuits in Gladys (for example "Aux 1" →
"Waterfall"): the widget and the messages use these names.

When the controller delays a change on purpose (a "Filter Off 35sec" countdown
for the heater cool-down), the key is not pressed again. A dashboard command
answers Gladys within 4 seconds and the remaining presses go on in the
background. Temperatures and salt not seen on the display for 30 minutes are no
longer sent (the water temperature only shows while the pump runs).

The heater and the pool/spa valves are read only on purpose: the controller
keeps its own thermostat and safeties, and the valves stay on the panel.

## Dashboard

The **Pool** widget shows the display of the controller as it reads now, the
water and air temperatures, the salt level, pool or spa, the heater and the
status, and up to four buttons that toggle a circuit (filter pump and lights by
default). A circuit that is on carries a check mark. Its settings hide the
display, choose the rows and the buttons.

## Scenes

### Triggers

- **Pool controller alert (Check System)**: the Check System LED lit up; the
  message of the display (low salt, no flow…) is in the variables.
- **Pool controller unreachable**: no frame from the controller for two minutes
  (converter off, Wi-Fi lost, bus cut).
- **Pool controller reachable again**: the frames come through again.

An alert already lit when the integration connects is not announced: only a
new one fires the trigger.

The states of the device (water temperature, filter pump…) are available in the
usual "Device state" trigger of Gladys.

### Actions

- **Switch pool circuits**: turns several circuits on or off at once, each key
  press confirmed by its LED. Output: the number of circuits switched.

### Scene ideas

- At 11 p.m., switch the lights and every aux off.
- On **Pool controller alert (Check System)**, send the message to your phone.
- When the salt level drops below 2700 ppm, send a reminder to add salt.

## Troubleshooting

- **"does not answer at this address and port"**: check the address and the
  port of the converter, and that it is in TCP server mode.
- **"no data from the pool controller"**: the converter answers but relays
  nothing: check the wiring (swap A and B), and the 19200 baud, 8 bits, no
  parity, 2 stop bits settings.
- **A command is not confirmed**: some Wi-Fi converters send too late after the
  keep-alive of the controller; an Ethernet converter or a wired one helps. A
  controller in Service or Timeout mode ignores the remote panels.
- Detailed logs: set `LOG_LEVEL=debug` on the integration container.

## Limits

- Developed without the hardware: the frames come from real captures, the
  wiring and the commands are untested on a real controller.
- Read only: heater, pool/spa mode. Not read: chlorinator output, super
  chlorination, speed and power of a variable speed pump.
- One controller per integration; the converter must be reachable from Gladys
  (no discovery on the network).
- Not affiliated with Hayward Holdings. Protocol from the `aqualogic` library
  by Sean Wilson (MIT), used by Home Assistant.
