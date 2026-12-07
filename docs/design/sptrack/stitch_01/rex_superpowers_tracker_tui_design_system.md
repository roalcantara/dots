---
name: "Rex Superpowers Tracker — Modern CLI Card System"
description: "A refined, dark developer-tool design system inspired by modern terminal cards, GitHub CI checks, and CLI dashboards."
---

## Overview

A modern developer-tool UI for tracking an AI coding agent through its full lifecycle (`spec → plan → stopped → tasks → needs you → review → rework → done → paused`). It pairs deep obsidian-slate terminal cards with hairline `1px` borders, pill-shaped progress tracks, inset command wells, crisp SVG/icon status indicators, and high-contrast semantic colors.

## Colors

Deep obsidian-slate surfaces (`#0A0D14`, `#111520`, `#181D2B`) replace flat navy so emerald green (`#3FB950`), electric cyan (`#56D4DD`), and warm amber (`#E3B341`) read clearly at a glance. Secondary text uses `#8B949E` for WCAG AA contrast against all dark surfaces.

```yaml
colors:
  primary: "#56D4DD"
  on-primary: "#0A0D14"
  canvas: "#0A0D14"
  surface: "#111520"
  on-surface: "#E6EDF3"
  surface-raised: "#181D2B"
  on-surface-raised: "#E6EDF3"
  surface-well: "#0B0E16"
  on-surface-well: "#C9D1D9"
  border-subtle: "#262D3F"
  muted: "#8B949E"
  accent: "#56D4DD"
  on-accent: "#0A0D14"
  heading: "#79C0FF"
  on-heading: "#0A0D14"
  done: "#3FB950"
  on-done: "#0A0D14"
  waiting: "#E3B341"
  on-waiting: "#0A0D14"
  error: "#F85149"
  on-error: "#262626"
  tint-done: "#12261E"
  tint-waiting: "#261F10"
  tint-accent: "#10242B"
```

## Typography

**Inter** handles readable UI labels, task titles, and agent questions, while **Cascadia Code** renders plan slugs, big tabular metrics, stage pills, and inset command/step lines.

```yaml
typography:
  display-lg:
    fontFamily: "Cascadia Code"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 36px
    letterSpacing: -0.5px
  headline-md:
    fontFamily: "Inter"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: -0.2px
  title-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  body-md:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0px
  label-sm:
    fontFamily: "Inter"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.4px
  mono-lg:
    fontFamily: "Cascadia Code"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  mono-md:
    fontFamily: "Cascadia Code"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "Cascadia Code"
    fontSize: 11px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

A single-column side-panel layout (`440px` wide) with consistent `16px` outer padding, `16px` card padding, `16px` vertical gap between cards, and `1px` hairline dividers inside the CI checks card.

```yaml
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 20px
  2xl: 24px
```

## Elevation & Depth

Layered dark surfaces (`canvas` → `surface` → `surface-raised` / `surface-well`) separated by crisp `1px` `border-subtle` hairlines and subtle semantic surface tints (`tint-done`, `tint-waiting`, `tint-accent`). No heavy drop shadows.

## Shapes

Modern developer-card geometry: `12px` (`rounded-md`) outer cards, `8px` (`rounded`) inner command/prompt wells, and `9999px` (`rounded-full`) progress tracks and status pills.

```yaml
rounded:
  sm: 6px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  full: 9999px
```

## Motion & Micro-interaction

Clean, understated state transitions (`150ms ease-out`) and a subtle rotating indicator on active running/reviewing tasks.

```yaml
motion:
  state-change:
    duration: 150ms
    delay: 0ms
    timingFunction: ease-out
```

## Voice & Content Strategy

Terse, high-signal developer copy: sentence case for headlines and task names, monospace slugs for plan names and commands, and explicit `[next]` / `now` / `rework` / `verdict` markers.
