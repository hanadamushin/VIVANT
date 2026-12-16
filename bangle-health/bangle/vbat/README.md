# Vital Battery

Estimates how recovered you are as a 0-100% battery, entirely on the watch.

- **Charge**: 10-minute slots where the wrist is still. Very still ("deep") slots charge
  faster. With "Sleep HR" on, the heart rate is sampled for up to a minute per slot while
  you rest; a night with a heart rate above your own baseline charges less.
- **Drain**: 2.5% per waking hour, plus the active energy logged by **HealthKit Sync**
  (`hksync`) scaled by body weight. Without `hksync` a rough step-based estimate is used.

Open the app for the level, today's drain, last night's sleep and the wake-up level of
recent nights. A widget shows the level on the clock.

Settings → Apps → Vital Battery: sleep heart rate on/off, the two stillness thresholds
(the health event's `movement` value), and a manual level.

The level is a personal, relative estimate - not a medical measurement. The first value is
a guess (70%); it settles after a night or two, and the heart rate baseline after about a week.
