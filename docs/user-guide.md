# Homey Dashboard – User Guide

This guide explains what the dashboard shows and how to use it. Installation, configuration and the API are described in the [Developer Guide](developer-guide.md).

**Tested setup:** the dashboard is developed and tested on a de-Googled Samsung Galaxy Tab A (model SM-T515) with Fully Kiosk Browser (Plus licence).

## 1. What the dashboard shows

- **Clock and date.** The time and date format follow your settings.
- **Weather card.** Outdoor temperature, weather icon and description. You choose which extra details are shown (feels-like temperature, humidity, air pressure, wind, precipitation, sunrise and sunset).
- **Measurement tiles.** Two, four or six tiles below the weather card. Each tile shows one numeric value from Homey (for example a temperature or a CO₂ level) under a name you choose.
- **Quick actions.** Eight buttons. Each button runs a Homey Flow or controls a Homey device.
- **Notifications.** The panel on the right lists the notifications that are currently active. The colour of the heading shows the most serious active severity.
- **Error bar.** A red bar directly above the Notifications panel. It shows problems that happened while you used the dashboard, for example a quick action that Homey could not run. Close a message with the × button.
- **Popups.** A camera or image can open over the dashboard (see section 4).

The dashboard interface is available in Dutch and English.

## 2. Settings

### Opening the settings

1. Press and hold the clock card for about one second.
2. Enter the settings PIN. Your administrator sets the PIN.
3. The settings stay unlocked while you keep using them. After 30 minutes without any activity they lock again and you return to the dashboard. Choosing **Back to dashboard** also locks them.

The settings pages can also be opened directly from the address bar. A direct address still asks for the PIN.

If you leave a page with unsaved changes, the dashboard asks whether you want to save, discard or stay on the page.

### The settings pages

- **General.** System status (Homey connection, dashboard service, version and uptime), the dashboard name, the dashboard language, date and time settings, the notification timeout, the Homey connection and the integration tokens that external tools use.
- **Quick actions.** Configure the eight buttons: name, icon and the action (a Homey Flow or a device action).
- **Notifications.** Turn notifications on or off and edit the conditions that trigger them. Conditions are built in a visual block editor.
- **Measurement tiles.** Choose how many tiles are shown (2, 4 or 6), the name of each tile and the Homey value it shows. A preview updates while you edit.
- **Weather.** Choose which weather details are shown, which Homey device or variable supplies each one, and which icon set is used.

Changes are saved with the **Save** button on each page. The dashboard on other screens updates automatically after a save.

## 3. Notifications

Notifications come from three sources.

### Notifications from conditions

These are configured in **Settings > Notifications**. A notification is shown while its condition is true and disappears when the condition becomes false. Conditions can use:

- values of Homey devices (for example a sensor reading or a device state);
- Homey Logic variables;
- comparisons (equal to, greater than, less than and so on);
- AND, OR and NOT combinations;
- time schedules (weekdays and a start and end time);
- durations (the condition must stay true for a set time before the notification appears).

A notification can also be created with a **timeout**. It then stays visible for a fixed time (from 1 minute to 24 hours), even when its condition becomes false earlier. Reactivating the condition during that time does not extend the timeout. The timer is not kept when the dashboard restarts.

### Notifications from other systems

Other systems, such as a Homey Flow that uses the dashboard app, can create notifications through the dashboard's notification interface. These notifications can have an expiry time. They appear in the same panel. You cannot edit or delete them on the dashboard; only the system that created them can change or remove them.

### Severity

| Severity | Shown as | Colour |
|---|---|---|
| Critical | CRITICAL | Red |
| Warning | WARNING | Amber |
| Info | INFO | Blue |

A notification marked **TEST** is a test notification.

If a Homey device or variable that a notification depends on is missing or cannot be read, the notification shows **Source unavailable**. Its status is then unknown, so it is not presented as active or inactive.

## 4. Popups

Popups show a live camera image or a still picture over the dashboard. They are opened by a Homey Flow or by an external system.

- **Camera popup.** Shows the live video of one Homey camera, with a title. The video is muted. A sound can play when the popup opens: **Doorbell**, **Alert** or **Chime**.
- **Image popup.** Shows one still picture with a title. Pictures can be JPEG, PNG, GIF or WebP, up to 4 MB.

### Rules

- Only one popup is shown at a time. A new popup replaces the one that is open.
- Close a popup with the **✕** button or with the Escape key.
- Popups without a time limit stay open until they are closed or replaced.
- Popups with a time limit show a countdown and close when the time runs out. In Homey Flows the options are 1, 5, 15 or 30 minutes, 1, 2, 6, 12 or 24 hours. External systems can set a limit of up to 24 hours.
- The sound of a popup may not play. Some browsers block sound until someone has touched the screen.
- If the dashboard is reloaded while a popup is open, the popup appears again. Popups are not stored: after a restart of the dashboard server they are gone.
- If a camera cannot be reached, the popup shows **Connection lost, reconnecting…** or **Live video is not available**. A picture that cannot be loaded shows **The image could not be shown**.

## 5. Language, date and time, and notification timeout

These settings are on the **General** page.

- **Dashboard language.** **Automatic** follows the language of your Homey. If that language is not available, English is used. You can also choose Nederlands or English. A manual choice is kept after a restart.
- **Time format.** 24-hour (for example 10:24) or 12-hour (10:24 AM).
- **Date format.** Short (DD-MM-YYYY), ISO (YYYY-MM-DD) or Long.
- **First day of the week.** Monday or Sunday.
- **Automatically hide after.** Choose Never (the default), 1, 2, 5, 10 or 30 seconds, or 1, 5, 15 or 30 minutes.

The timeout applies only to the temporary red error messages in the error bar. It does not hide notifications from Homey. Those stay visible for as long as their condition is true, or until their timeout or expiry time has passed.

## 6. Messages you may see

| Message | What it means | What to do |
|---|---|---|
| Connection to dashboard server failed | The page cannot reach the dashboard server. | Check the network of the tablet or screen. Reload the page. If it still fails, ask your administrator to check the server. |
| Connection to Homey Pro failed | The dashboard runs, but it cannot reach Homey. | Check that Homey is switched on and on the network. Ask your administrator to check the Homey connection. |
| Red error bar message | A quick action could not be run, for example because the device is unavailable. | Try again later. Close the message with ×. |
| Source unavailable | A Homey device or variable used by a notification is missing or cannot be read. | Ask your administrator to check the notification's source. |
| Data temporarily unavailable | Some dashboard data could not be loaded just now. | The dashboard tries again automatically. |
| Notifications unavailable | The notification configuration could not be loaded. | Reload the page. |

## 7. Troubleshooting

The dashboard has a troubleshooting page at:

```
http://<dashboard-address>/troubleshooting
```

It shows whether the dashboard server is running, whether Homey is connected, and a list of test tools. The page is in English only.

Basic checks, in this order:

1. **Does the dashboard load?** If not, check the network connection of the screen and the address you use.
2. **Is the dashboard server running?** The troubleshooting page shows the server status. If the page does not load at all, ask your administrator to check that the dashboard container is running.
3. **Is Homey connected?** The troubleshooting page and the **General** page show the Homey status. If Homey is offline, check that Homey Pro is switched on and reachable from the server's network.
4. **Do quick actions fail?** Check that the Homey device is online. Then try the action again.
5. **Does the camera not show live video?** Check that the camera uses H.264 (see the FAQ). Then open the **Camera & H.265 video** test on the troubleshooting page. It explains which browsers can play the camera format. The test needs the settings PIN. The report at the bottom can be copied and sent to your administrator. It contains no passwords or keys.

If a problem remains, send your administrator the time it happened, the message you saw and, where possible, the report from the troubleshooting page.

## 8. FAQ

**Why does a camera not show live video?**
The dashboard and the Homey app only play cameras that use **H.264**. Cameras that use **H.265** do not play, neither on the dashboard nor in Homey. Set the video stream of each camera to H.264 in the camera's own app or settings, then reload the dashboard.

**Why does a popup show a still image instead of live video?**
An image popup shows one picture that was sent with a flow. It has no live video. Use a camera popup for live video.

**Can I see two popups at the same time?**
No. A new popup replaces the one that is open. A camera popup and an image popup replace each other.

**How do I close a popup?**
Press the × in the popup, press Escape, or wait until the countdown ends. A popup without a countdown stays open until it is closed, replaced or dismissed.

**Why does an error message stay on the screen?**
The notification timeout is set to **Never** on a new installation. Change it in **General > Notifications > Timeout to hide automatically**. Active Homey notifications stay visible as long as their condition is true.

**Why is the list in a dropdown not at the top?**
When a dropdown opens, it scrolls to the selected item, so you see your current choice.
