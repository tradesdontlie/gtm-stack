# Worked example: product-microcopy

This is a practice job. Daybook does not exist, and the facts are made up. The texts below came from the models, and nobody edited them.

## The request

Daybook, a shared calendar app. For someone who just tried to save an event while the connection was down. Channel: error. Action: keep the app open until the event is saved.

- F1: The event is kept on this device.
- F2: Daybook tries to save it again every 30 seconds while the app is open.
- F3: Other people cannot see the event until it is saved.
- F4: If the app is closed before then, the event is lost.

## The plan

- Reader: Someone who has just pressed save on an event in Daybook while the connection was down, already knows the app and what they were doing, and wants to know at once whether the event saved.
- Promise: Your event is not saved yet, but it is kept on this device, and Daybook keeps trying to save it as long as you keep the app open.
- Voice: crisp-technologist. The reader is mid-task, knows most of the context and needs the status and the one action at a glance, which short verb-first blocks deliver best in an error message.

Criteria:

- Does the text answer "Did it save or not?" by stating that the event is not saved yet?
- Does the text tell the reader to keep the app open until the event is saved?
- Does the text say that the event is lost if the app is closed before it is saved?
- Does the text say that Daybook tries again by itself every 30 seconds while the app is open?
- Does the text say that other people cannot see the event until it is saved?

Angles, with how likely a writer is to take each one. The judge picked the marked ones, and the first writer got none.

1. **Picked.** The writer's own way in
2. **Picked.** Lead with the status: not saved yet, kept on this device, so keep the app open while Daybook tries again. (38%)
3. **Picked.** Lead with the action: keep Daybook open, then explain that closing it before the save loses the event. (22%)
4. Lead with reassurance: Daybook is already retrying every 30 seconds, so the reader's only job is to leave the app open. (16%)
5. **Picked.** Answer the customer's own question, "Did it save or not?", with a plain "Not yet", then say what makes it a yes. (8%)
6. Start from the other people: they cannot see this event yet, so do not assume they know about it until it is saved. (6%)
7. **Picked.** Contrast two choices side by side: app open means another try every 30 seconds, app closed means the event is gone. (5%)
8. **Picked.** Show where the event is now: only on this device, not in the shared calendar, and the open app is its only way there. (3%)
9. Split the work in two: Daybook's part is trying again every 30 seconds, the reader's part is not closing the app. (2%)

## Draft d1

Angle: The writer's own way in

First review:

| Found by | Gate | Severity | Passage | Defect | Ruling |
| --- | --- | --- | --- | --- | --- |
| reviewer | clarity | minor | Close it before the event saves and you'll lose it. | Uses 'it' for two different things in one sentence: the app and the event. | unclear |

The text as it reaches the owner:

> **Not saved yet. Keep Daybook open.**
>
> You're offline, so your event is only on this device. Daybook tries again every 30 seconds while the app is open. Close it before the event saves and you'll lose it. Until then, no one else can see it.

## Draft d4

Angle: Answer the customer's own question, "Did it save or not?", with a plain "Not yet", then say what makes it a yes.

First review: no findings.

The text as it reaches the owner:

> **Not saved yet**
>
> Keep Daybook open until your event saves. You're offline, so it's only on this device, and nobody else can see it.
>
> We retry every 30 seconds. Close the app before it saves and you'll lose the event.

## Draft d2

Angle: Lead with the status: not saved yet, kept on this device, so keep the app open while Daybook tries again.

First review: no findings.

The text as it reaches the owner:

> **Not saved yet. Keep Daybook open.**
>
> You lost connection, so your event is only on this device. Daybook tries again every 30 seconds while the app is open. Close it before the event saves and you'll lose the event. Until then, no one else can see it.

## Draft d6

Angle: Show where the event is now: only on this device, not in the shared calendar, and the open app is its only way there.

First review: no findings.

The text as it reaches the owner:

> **Not saved yet. Keep Daybook open.**
>
> Your event is only on this device, so nobody else can see it. Daybook tries again every 30 seconds while the app is open. Close it before the event saves, and the event is lost.

## Draft d3

Angle: Lead with the action: keep Daybook open, then explain that closing it before the save loses the event.

First review:

| Found by | Gate | Severity | Passage | Defect | Ruling |
| --- | --- | --- | --- | --- | --- |
| reviewer | clarity | minor | Close the app now and it's gone. | 'Now' narrows the risk; the event is lost if closed anytime before it saves. | unclear |

The text as it reaches the owner:

> **Keep Daybook open. Your event isn't saved yet.**
>
> You lost connection, so the event is only on this device. Close the app now and it's gone.
>
> Daybook tries again every 30 seconds. Until it saves, no one else can see the event.

## Draft d5

Angle: Contrast two choices side by side: app open means another try every 30 seconds, app closed means the event is gone.

First review:

| Found by | Gate | Severity | Passage | Defect | Ruling |
| --- | --- | --- | --- | --- | --- |
| reviewer | veracity | major | **App closed:** the event is lost. | Omits "before it saves," implying closing the app anytime loses the event. | upheld |

The text as it reaches the owner, with its open findings:

> **Not saved yet. Keep Daybook open.**
>
> You're offline, so your event is only on this device. Others can't see it yet.
>
> **App open:** Daybook tries again every 30 seconds.
> **App closed:** the event is lost.

## Cost

12 model calls, 81 seconds of model time and $0.05 at list price. The reviewer reports no price, so its calls are not in the sum.
