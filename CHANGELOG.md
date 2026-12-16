# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-16

### Added

- Hayward AquaLogic, ProLogic and Goldline pool controllers, locally through an
  RS-485 to Wi-Fi or Ethernet converter: water and air temperatures, salt
  level, filter pump, lights, Aux 1 to 6, heater, pool or spa mode, Check
  System alert and its message.
- Filter pump, lights and aux switched from Gladys by the controller's own
  keys, each press confirmed by the LED, never pressed while the state is
  unknown.
- Pool dashboard widget: the controller's display, readings and up to four
  circuit buttons.
- Scene triggers: controller alert (Check System), controller unreachable,
  reachable again. Scene action: switch several circuits at once.
- "Test the connection" action, configuration in English, French, German and
  Spanish.

[Unreleased]: https://github.com/guim31/gladys-aqualogic/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-aqualogic/releases/tag/v1.0.0
