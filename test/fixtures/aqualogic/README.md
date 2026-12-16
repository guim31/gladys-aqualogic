# Bus captures

Raw RS-485 captures of a real AquaLogic controller (display bus, 19200 baud),
taken from the tests of the [`aqualogic`](https://github.com/swilson/aqualogic)
Python library by Sean Wilson (MIT License), which the Home Assistant
integration uses. They hold no personal data: LED words, display messages
(temperatures, salt, day and time, menus) and panel key presses.

| File                | What happens on the bus                       |
| ------------------- | --------------------------------------------- |
| `idle.bin`          | default menu: pool 0 °C, air 1 °C, heater     |
| `pool_on.bin`       | spa → pool, filter off then on, salt 3.1 g/L  |
| `spa_on.bin`        | spa mode, spa -7 °C, air -6 °C                |
| `lights_on.bin`     | lights key pressed, LED on                    |
| `lights_on_off.bin` | aux 1 off, lights on then off                 |
| `aux1_on_off.bin`   | aux 1 on then off                             |
| `aux2_on_off.bin`   | aux 2 on then off, "Chlorinator Off No Flow"  |
| `settings_menu.bin` | settings menu browsed (heaters, chlorinators) |
