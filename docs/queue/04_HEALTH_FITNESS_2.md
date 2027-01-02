<!-- The owner's brief, saved verbatim from the conversation. Real people's names are replaced with invented ones (Sam, Alex, Jordan); nothing else is changed. -->

ASH HQ — HEALTH & FITNESS 2.0
Comprehensive Personal Health Intelligence, Fitness Tracking, Recovery, Training Progression, Medical Organization, and Automation Overhaul
1. MASTER OBJECTIVE
Execute a comprehensive overhaul of Ash HQ's Health and Fitness functionality.
This sprint consolidates:

* The complete previously discussed Fitness 2.0 overhaul.
* All Odyssey-inspired workout tracking functionality.
* Advanced live workout experiences.
* Interactive anatomical muscle visualization.
* Muscle recovery and soreness tracking.
* Strength progression and personal records.
* Training programs and workout intelligence.
* Complete Apple Health integration review.
* Advanced sleep intelligence.
* Intelligent nutrition tracking.
* Medical records.
* Laboratory results.
* Medication and supplement management.
* Symptom tracking.
* Preventive care.
* Mental wellbeing.
* General activity tracking.
* Workout video analysis tools.
* Gym equipment tracking.
* Training experiments.
* Environmental information.
* Travel health integration.
* Health expense intelligence.
* Personal health baselines.
* Health data quality monitoring.
* Emergency health profiles.
* Automatic daily, weekly, monthly, and annual health briefings.

The objective is to create a comprehensive, interconnected personal health operating system rather than numerous disconnected trackers.
Ash HQ should become my primary application for managing my fitness, physical health, training history, recovery, nutrition, and personal health information.
The system should collect information automatically wherever possible, intelligently organize that information, identify meaningful patterns, and present useful insights.
Manual entry should primarily exist for information that cannot be reliably collected through existing integrations.
This is one comprehensive sprint. Do not artificially divide it into numerous additional planning or implementation sprints.
2. DEVELOPMENT PRINCIPLES
My foundational Ash HQ preferences remain:

* Ash HQ is primarily for my personal use.
* Automatic collection wherever possible.
* Track, analyze, and recommend.
* Separate from Specular HQ, with selected authorized business integrations.
* Desktop and mobile equally important.
* Comprehensive functionality beneath a simple default experience.
* Premium visual quality.
* Intelligent automation.
* Minimal manual setup.
* Confirmation for consequential external actions.

Before implementing anything:

* Inspect the current repository.
* Review existing Health and Fitness functionality.
* Review previous sprint implementations.
* Identify reusable components and services.
* Preserve existing functionality and records.
* Extend working systems instead of duplicating them.
* Check existing Apple Health connectivity.
* Check current voice capture capabilities.
* Check existing Time, Wealth, Travel, and People integrations.
* Follow the established backup and deployment architecture.

Do not require me to provide private medical records, physique photos, or real fitness data for development.
Use synthetic or appropriately licensed sample data.
PART I — HEALTH AND FITNESS ARCHITECTURE
3. DEPARTMENT ORGANIZATION
Maintain a clear distinction between Health and Fitness while allowing them to share the same underlying health intelligence infrastructure.
Health capabilities

* Health Intelligence
* Sleep
* Nutrition
* Hydration
* General Activity
* Mental Wellbeing
* Medical History
* Medical Records
* Laboratory Results
* Medications
* Supplements
* Symptoms
* Preventive Care
* Health Documents
* Emergency Profile

Fitness capabilities

* Fitness Overview
* Live Workout
* Training Programs
* Exercise Library
* Muscle Recovery
* Strength Progression
* Workout History
* Cardio
* Mobility
* Body & Physique
* Exercise Technique
* Gym & Equipment
* Fitness Analytics
* Fitness Goals

Do not necessarily expose every capability as an independent permanent navigation button.
Organize related features through:

* Logical navigation groups.
* Tabs.
* Contextual pages.
* Expandable sections.
* Global shortcuts.
* Progressive disclosure.

Users should not need to understand the underlying architecture to use the application.
Health and Fitness must reference shared source records rather than maintaining duplicate information.
4. UNIFIED HEALTH DATA ARCHITECTURE
Create or extend the shared health data model to support:

* Health measurements.
* Device observations.
* Workouts.
* Exercise sets.
* Sleep records.
* Nutrition records.
* Recovery logs.
* Medical documents.
* Laboratory observations.
* Medication records.
* Symptom records.
* Activity records.
* User-reported wellbeing.
* Health-related appointments.
* Personal goals.

For measurements and observations, preserve appropriate metadata:

* Measurement type.
* Value.
* Units.
* Timestamp.
* Time zone.
* Source.
* Device.
* Import identifier.
* Data quality.
* Recorded versus estimated status.
* Supporting documents.
* Original source values.
* Revision history.

Distinguish:

* Device measurements.
* Manually reported observations.
* Imported historical information.
* Mathematical estimates.
* AI-generated summaries.

Do not merge incompatible measurements or silently replace genuine observations with estimates.
PART II — APPLE HEALTH AND AUTOMATIC COLLECTION
5. INSPECT EXISTING APPLE HEALTH INTEGRATION
I believe Apple Health may already automatically synchronize with Ash HQ.
Before creating another integration:

* Inspect existing Apple Health code.
* Identify the current ingestion mechanism.
* Inspect existing authorization and upload endpoints.
* Identify supported data types.
* Identify synchronization frequency.
* Determine whether synchronization occurs automatically or through historical imports.
* Verify what is actually functioning.
* Preserve existing configuration.

If the existing integration works, extend it.
Do not require me to reconnect Apple Health, reinstall an application, create new shortcuts, enter new credentials, or perform additional setup without a genuine technical reason.
6. COMPREHENSIVE HEALTH DATA COLLECTION
Where existing authorized sources support them, automatically collect and organize:

* Steps.
* Walking distance.
* Running distance.
* Exercise minutes.
* Active energy.
* Resting heart rate.
* Heart rate.
* Heart rate variability.
* Sleep duration.
* Recorded sleep stages.
* Respiratory rate.
* Recorded blood oxygen measurements.
* Body weight.
* Body composition measurements.
* Recorded workouts.
* Cardio fitness estimates.
* Other explicitly authorized health observations.

Do not manufacture unavailable metrics.
Clearly disclose the source and freshness of each measurement.
If multiple devices provide overlapping records, reconcile them using appropriate source identifiers and aggregation methods rather than indiscriminately summing duplicates.
Distinguish Apple Health records from manually recorded Ash HQ workouts.
7. AUTOMATIC SYNCHRONIZATION INFRASTRUCTURE
Support:

* Incremental synchronization.
* Historical backfill where authorized.
* Duplicate prevention.
* Failed synchronization recovery.
* Source attribution.
* Import history.
* Time zone consistency.
* Unit normalization.
* Device-specific identifiers.
* Edits and deletions where supported by the integration.
* Interrupted synchronization recovery.

Create a simple Apple Health connection status interface showing:

* Connection status.
* Last successful synchronization.
* Most recent record by data type.
* Connected data types.
* Missing data.
* Synchronization issues.
* Relevant resolution actions.

Do not show a connection as healthy merely because credentials exist.
Never claim automatic synchronization is functioning without evidence of successful data ingestion.
8. IOS AND NATIVE CAPABILITY LIMITATIONS
A normal website cannot automatically access Apple HealthKit in the same manner as an authorized native iOS application.
Respect this technical limitation.
Use the existing authorized synchronization mechanism wherever possible.
If certain additional capabilities would genuinely require a native companion, prepare a minimal optional architecture for:

* HealthKit access.
* Apple Watch integration.
* Lock-screen Live Activities.
* Native background workout notifications.
* Native workout controls.

Do not make an unfinished native application a requirement for Fitness 2.0.
The existing website must remain independently functional.
Support official Apple Health export imports where useful, with selective import controls and duplicate detection.
Clearly distinguish historical import capabilities from continuous synchronization.
PART III — HEALTH INTELLIGENCE CENTER
9. CENTRAL HEALTH INTELLIGENCE ENGINE
Create a centralized intelligence layer that continuously analyzes the user's available health information.
Automatically identify meaningful changes involving:

* Sleep.
* Resting heart rate.
* Heart rate variability.
* Daily activity.
* Workout performance.
* Reported fatigue.
* Reported soreness.
* General wellbeing.
* Body measurements.
* Health record completeness.
* Recurring symptoms.

Each insight should include:

* Clear explanation.
* Relevant measurement.
* Historical comparison.
* Supporting records.
* Time range.
* Data availability.
* Confidence or uncertainty.
* Suggested review action.

Do not fabricate explanations.
Do not present statistical observations as medical diagnoses.
Avoid repetitive findings and unnecessary alerts.
Implement grouping, prioritization, snoozing, dismissal, and correction.
10. PERSONAL HEALTH BASELINES
Where sufficient reliable historical information exists, establish personal baselines for relevant metrics.
Examples:

* Resting heart rate.
* Heart rate variability.
* Sleep duration.
* Sleep timing.
* Daily activity.
* Recorded respiratory rate.
* Subjective energy.
* Reported soreness.
* Training performance.

Use transparent methods such as:

* Rolling historical averages.
* Historical ranges.
* Comparable observation periods.
* Minimum data requirements.
* Appropriate outlier handling.

Allow tuning baseline periods.
Identify significant changes without assuming that all deviations are dangerous.
Do not treat personal baselines as medical definitions of normality.
Do not calculate misleading baselines from insufficient or incompatible data.
11. HEALTH DATA QUALITY MONITORING
Continuously inspect the reliability of the available information.
Identify:

* Missing days.
* Disconnected sources.
* Stale measurements.
* Duplicate observations.
* Conflicting device measurements.
* Incorrect unit conversions.
* Incomplete workout records.
* Unsupported metrics.
* Data ingestion failures.
* Sudden changes attributable to different measurement sources.

Provide meaningful resolution actions.
Make source freshness available throughout relevant interfaces.
Do not silently substitute synthetic values for missing health information.
PART IV — FITNESS 2.0: ODYSSEY-INSPIRED FUNCTIONALITY
12. FUNCTIONAL REFERENCE
One of my existing fitness applications is Odyssey — Ranked Gym Tracker.
Official functional references:
https://www.odysseyfit.app/
https://apps.apple.com/us/app/odyssey-ranked-gym-tracker/id6747570136
I particularly enjoy:

* Live workout tracking.
* Automatic rest timers.
* Interactive workout interfaces.
* Exercise progression.
* Muscle freshness visualization.
* Strength rankings.
* Personal records.
* Training analytics.
* Custom training routines.

Implement comparable functionality independently within Ash HQ.
Do not extract or reproduce proprietary source code, proprietary ranking algorithms, proprietary assets, exact branded interfaces, or visually indistinguishable application designs.
Build an original Ash HQ experience that provides the functionality I need and extends it through cross-department integration.
13. FITNESS COMMAND CENTER
Create a premium Fitness overview containing useful contextual information:

* Today's planned workout.
* Start Workout action.
* Interactive muscle map.
* Recent workout history.
* Current training program.
* Recent personal records.
* Weekly training consistency.
* Strength trends.
* Upcoming workouts.
* Relevant recovery information.
* Training goals.

Prioritize actionable information for today's session.
Allow customization.
Avoid overwhelming the default page with every advanced chart.
PART V — LIVE WORKOUT EXPERIENCE
14. COMPLETE LIVE WORKOUT MODE
Build a dedicated gym experience optimized for iPhone use.
Support:

* Starting saved routines.
* Starting scheduled workouts.
* Repeating previous workouts.
* Starting empty sessions.
* Adding exercises.
* Removing exercises.
* Reordering exercises.
* Substituting exercises.
* Skipping exercises.
* Pausing workouts.
* Resuming workouts.
* Saving unfinished workouts.
* Recovering interrupted workouts.
* Completing workouts.

Persist the active session automatically.
Make workout controls accessible without navigating through multiple screens.
15. INTERACTIVE WORKOUT INTERFACE
During a workout display:

* Current exercise.
* Exercise demonstration.
* Targeted muscles.
* Previous performance.
* Current sets.
* Recorded weight.
* Repetitions.
* Optional RPE or RIR.
* Rest timer.
* Upcoming exercises.
* Workout elapsed time.
* Session progress.

Make common actions extremely fast:

* Complete set.
* Change weight.
* Change reps.
* Add set.
* Change exercise.
* Start rest.
* Skip rest.

Use:

* Large touch targets.
* Numeric keypads.
* Increment buttons.
* Contextual controls.
* Sticky workout actions.
* Bottom sheets.
* Subtle motion.
* Optional supported haptics.

The normal workflow should require one or two interactions to log a set.
16. INTELLIGENT SET LOGGING
Automatically prefill appropriate previous performance information.
Example:
If my previous workout contained:

* 50 lb × 10
* 50 lb × 10
* 55 lb × 8

Show those records as reference values for today's session.
Support:

* Warm-up sets.
* Working sets.
* Drop sets.
* Supersets.
* Giant sets.
* Circuits.
* Failure sets.
* Timed sets.
* Bodyweight exercises.
* Weighted bodyweight exercises.
* Assisted exercises.
* Unilateral movements.
* Technique-focused sets.

Optional metrics:

* RPE.
* RIR.
* Tempo.
* Actual rest duration.
* Range of motion.
* Equipment settings.
* Technique notes.
* Discomfort notes.

Do not require advanced fields for ordinary workouts.
Maintain clear conventions for dumbbell weights, combined weights, assistance, bodyweight, and machine resistance.
17. AUTOMATIC REST TIMERS
Automatically start a rest timer when a set is completed.
Support:

* Exercise-specific rest durations.
* Routine-specific rest durations.
* Configurable defaults.
* Manual timer start.
* Pause.
* Resume.
* Restart.
* Skip.
* Add time.
* Subtract time.
* Actual rest duration tracking.

Use a premium animated timer visualization.
Allow the timer to remain available while moving between exercises or Ash HQ pages.
Support sounds, vibration, and notifications where the platform permits.
Base timer restoration on persisted timestamps rather than relying on a continuously executing JavaScript interval.
Correctly restore the countdown after:

* Refreshing the page.
* Locking the screen.
* Browser suspension.
* Navigating away.
* Reopening the application.

Do not guarantee background alarms where iOS browser restrictions prevent reliable delivery.
18. ADDITIONAL TRAINING TIMERS
Support:

* Stopwatch.
* Interval timers.
* Work/rest intervals.
* Circuit timers.
* EMOM-style sessions.
* AMRAP-style sessions.
* Isometric holds.
* Stretching timers.
* Timed cardio.

Allow reusable presets.
Keep these timers accessible without requiring a full workout session.
19. OFFLINE GYM USAGE
Provide dependable workout logging during poor internet connectivity.
Where supported:

* Cache relevant exercise information.
* Persist active sessions locally.
* Queue unsynchronized set records.
* Restore sessions after interruption.
* Synchronize when connectivity returns.
* Prevent duplicate workout records.
* Clearly indicate synchronization status.

Handle simultaneous edits from multiple devices safely.
Protect cached private information according to existing security requirements.
PART VI — EXERCISE LIBRARY AND TECHNIQUE
20. COMPREHENSIVE EXERCISE LIBRARY
Create or extend a high-quality exercise library covering:

* Barbells.
* Dumbbells.
* Machines.
* Cable exercises.
* Bodyweight.
* Assisted movements.
* Resistance bands.
* Kettlebells.
* Cardio.
* Mobility.
* Stretching.
* Conditioning.
* Custom exercises.

Use original, appropriately licensed, or public-domain illustrations and demonstrations.
Do not copy proprietary fitness application assets.
Prioritize accurate, useful exercise coverage rather than inflated exercise counts.
21. EXERCISE INFORMATION
Each exercise should support:

* Name.
* Alternative names.
* Equipment.
* Movement pattern.
* Primary muscles.
* Secondary muscles.
* Exercise classification.
* Measurement method.
* General technique guidance.
* Related exercises.
* Exercise alternatives.
* Personal notes.
* Visual demonstrations.

Support tracking by:

* Weight.
* Reps.
* Time.
* Distance.
* Pace.
* Incline.
* Resistance.
* Assistance.
* Relevant combinations.

Use stable exercise identities so historical records survive renaming.
22. EXERCISE SEARCH AND SUBSTITUTION
Support searching by:

* Name.
* Muscle.
* Equipment.
* Movement pattern.
* Exercise type.
* Favorites.
* Recent history.
* Saved routines.

Provide useful substitutions based on:

* Similar movement patterns.
* Relevant muscle groups.
* Available equipment.
* Recorded exercise preferences.
* Reported limitations.

Do not claim substitutions are medically appropriate for an injury without sufficient basis.
23. INDIVIDUAL EXERCISE PROFILES
Each exercise profile should include:

* Personal records.
* Historical performance.
* Recorded weights.
* Recorded repetitions.
* Estimated strength trends.
* Session frequency.
* Volume trends.
* Equipment context.
* Technique notes.
* Personal demonstration videos.
* Recent workout history.

Allow comparing performance across selected date ranges.
Make key historical information visible during live workouts.
24. PRIVATE EXERCISE TECHNIQUE JOURNAL
Allow recording and attaching videos to exercises, sets, and workouts.
Support:

* Private video uploads.
* Slow-motion playback.
* Frame-by-frame playback.
* Side-by-side comparisons.
* Date-based comparisons.
* Personal annotations.
* Exercise-specific organization.
* Linking recorded weight and reps.

Optional AI-assisted observations may be supported only through existing authorized processing permissions.
Clearly label limitations.
Do not use video analysis to diagnose injuries, guarantee correct form, or certify that an exercise is safe.
Keep all recordings private by default.
PART VII — ANATOMICAL MUSCLE MAP AND RECOVERY
25. ORIGINAL INTERACTIVE BODY VISUALIZATION
Build an advanced anatomical body map.
This is one of the most important visual deliverables.
Support:

* Front view.
* Back view.
* Individually selectable muscle groups.
* Animated muscle highlighting.
* Meaningful color gradients.
* Interactive tooltips.
* Mobile touch selection.
* Detailed muscle profiles.

Include useful anatomical differentiation between:

* Chest.
* Front deltoids.
* Side deltoids.
* Rear deltoids.
* Biceps.
* Triceps.
* Forearms.
* Trapezius.
* Upper back.
* Lats.
* Lower back.
* Abdominals.
* Obliques.
* Glutes.
* Quadriceps.
* Hamstrings.
* Calves.
* Hip adductors.

Use high-quality original illustrations.
Avoid crude generic silhouettes.
Do not copy another fitness application's anatomical artwork.
26. MULTIPLE MUSCLE MAP MODES
Implement the following modes:
Recovery
Show estimated recovery using recorded training and subjective feedback.
Soreness
Show user-reported soreness separately from calculated recovery.
Training Volume
Show muscle-specific training exposure over selected periods.
Training Frequency
Show recent training dates and frequency.
Strength Progression
Show relevant exercise performance trends by muscle group.
Training Balance
Show relative distribution of recorded training workload.
Workout Preview
Highlight muscles involved in a planned routine.
Workout Summary
Highlight muscles involved in a completed workout.
Allow switching between modes with smooth visual transitions.
Clicking a muscle should reveal its corresponding exercise history and analytics.
27. MUSCLE RECOVERY ESTIMATION
Develop a transparent approximate recovery model using available inputs:

* Recent exercise history.
* Exercise muscle associations.
* Recorded sets.
* Recorded effort.
* Training frequency.
* Time since training.
* Recent workload.
* Reported soreness.
* Reported fatigue.
* Available sleep records.
* Subjective readiness.

Distinguish:

* Actual recorded soreness.
* Estimated training exposure.
* Estimated recovery.
* Subjective readiness.

Numerical recovery percentages must be presented as model estimates, not physiological measurements.
Explain the contributing factors.
Do not claim a recovery score proves a particular muscle is safe to train.
Allow user-reported information to override generalized assumptions.
28. INTERACTIVE SORENESS ENTRY
Replace generic soreness forms with a visual body-based entry experience.
Allow selecting one or multiple muscles and recording:

* None.
* Mild.
* Moderate.
* Significant.
* Severe.
* Optional precise rating.
* Notes.
* Changes since previous check-in.

Make it possible to log a full-body soreness check-in quickly.
Distinguish ordinary soreness from pain and potential injury concerns.
If concerning symptoms are recorded, avoid automatically suggesting continued or more intense training of the affected area.
PART VIII — TRAINING PROGRAMS
29. CUSTOM TRAINING PROGRAM BUILDER
Support:

* Push/Pull/Legs.
* Upper/Lower.
* Full body.
* Custom splits.
* Strength programs.
* Hypertrophy programs.
* Conditioning programs.
* Home workouts.
* Travel workouts.
* Mixed training.
* Rest days.

Support flexible training cycles rather than requiring traditional seven-day programs.
Maintain:

* Program version history.
* Reusable workout templates.
* Program start dates.
* Target frequencies.
* Progression preferences.
* Optional training goals.

Changes to a program must not rewrite completed workouts.
30. VISUAL ROUTINE BUILDER
Build routines through:

* Drag-and-drop exercise organization.
* Exercise search.
* Muscle-based exercise selection.
* Equipment filters.
* Exercise substitutions.
* Set targets.
* Rep ranges.
* Rest durations.
* Warm-up sets.
* Optional effort targets.
* Notes.

Display live muscle coverage.
Summarize:

* Planned exercise count.
* Planned sets.
* Estimated workout duration.
* Targeted muscles.
* Movement patterns.

Allow duplication and reusable routine variants.
31. INTELLIGENT WORKOUT ASSISTANCE
Suggest useful adjustments based on:

* Current program.
* Recorded recovery.
* Recent workload.
* Calendar availability.
* Equipment availability.
* Personal preferences.
* Reported limitations.
* Travel arrangements.

Examples:

* Suggest the next workout in my current split.
* Offer alternatives when equipment is unavailable.
* Suggest a shortened routine if time is limited.
* Identify a missed workout requiring rescheduling.
* Highlight training exposure differences.
* Suggest reviewing persistent fatigue.

Do not automatically impose new training programs.
Do not encourage training through significant pain.
Keep all suggestions editable and evidence-based.
32. PROGRAM ADHERENCE AND DELOAD REVIEW
Track:

* Planned workouts.
* Completed workouts.
* Rescheduled workouts.
* Skipped workouts.
* Planned versus completed sets.
* Routine consistency.

Identify patterns worth reviewing:

* Repeated missed targets.
* Sustained performance decreases.
* High reported fatigue.
* Persistent soreness.
* Significant workload changes.

Allow creating reduced-workload or deload templates.
Frame these as optional training adjustments rather than medical diagnoses.
Do not penalize healthy rest or encourage compulsive workout streaks.
PART IX — STRENGTH PROGRESSION AND GAMIFICATION
33. CONFIGURABLE PROGRESSION ENGINE
Support:

* Double progression.
* Fixed weight progression.
* Rep-based progression.
* RPE-based progression.
* RIR-based progression.
* Percentage-based templates.
* Maintenance.
* Manual progression.

Use actual recorded performance.
Consider available equipment increments, workout history, user preferences, and reported effort.
Present suggested changes rather than automatically increasing recorded weights.
Do not recommend progression merely to improve a score or ranking.
Explain the basis of recommendations.
34. PERSONAL RECORDS
Automatically detect appropriate:

* Heaviest recorded weight.
* Best performance for a given rep count.
* Highest repetitions at a given weight.
* Estimated strength milestones.
* Timed hold records.
* Cardio records.
* Relevant volume achievements.

Prevent misleading comparisons involving:

* Different equipment.
* Assisted variations.
* Changed exercise technique.
* Different weight conventions.
* Incompatible exercise variations.
* Invalid or incomplete records.

Maintain historical personal record timelines.
Use optional achievement animations.
35. ESTIMATED STRENGTH
Provide estimated one-repetition maximum calculations for suitable exercises using documented established methods.
Allow:

* Historical comparisons.
* Calculation explanations.
* Appropriate formula selection.
* Estimated strength trends.

Distinguish estimated maximums from actually performed maximums.
Avoid encouraging unsafe maximum-effort testing.
Limit calculations to suitable exercises and input ranges.
36. PERSONAL STRENGTH RANKINGS
Create an original progression system inspired by the motivating aspects of fitness ranking applications.
Support:

* Exercise-specific levels.
* Personal baseline progression.
* Muscle-group progression.
* Historical strength development.
* Training consistency milestones.
* Program achievements.

If externally sourced strength standards are incorporated, verify their applicability and licensing.
Do not invent population percentiles.
Do not copy Odyssey's proprietary ranking algorithm or thresholds.
Personal rankings should reward constructive progress rather than unsafe intensity.
Allow turning rankings off completely.
37. FITNESS ACHIEVEMENTS
Support optional achievements for:

* Personal records.
* Workout milestones.
* Program completion.
* Consistency.
* Exercise variety.
* Goal accomplishments.
* Returning to training.
* Maintaining sustainable routines.

Avoid achievements that incentivize excessive exercise, unhealthy body changes, or ignoring recovery.
PART X — ADVANCED FITNESS ANALYTICS
38. WORKOUT ANALYTICS
Provide interactive charts for:

* Training frequency.
* Workout duration.
* Exercise frequency.
* Completed sets.
* Repetitions.
* Recorded weight.
* Volume.
* Training effort.
* Rest duration.
* Estimated strength.
* Personal records.
* Program adherence.

Support:

* Daily.
* Weekly.
* Monthly.
* Annual.
* Lifetime.
* Custom date ranges.

Allow filtering by:

* Program.
* Exercise.
* Muscle group.
* Gym.
* Equipment.
* Workout type.

39. MUSCLE-SPECIFIC ANALYTICS
Track:

* Direct training sets.
* Estimated indirect exposure.
* Training frequency.
* Recent workload.
* Exercise contributions.
* Training distribution.
* Historical changes.

Clearly document how assistance and secondary muscle involvement are estimated.
Avoid presenting these estimates as exact physiological workload.
40. TRAINING BALANCE INTELLIGENCE
Identify patterns such as:

* Consistently lower muscle-group exposure.
* Repeatedly omitted movement patterns.
* Differences between planned and completed workouts.
* Significant recent workload changes.
* Recorded unilateral differences.
* Overlapping demands across consecutive sessions.

Provide supporting evidence.
Do not automatically impose a universal ideal training balance.
41. WORKOUT COMPARISON
Allow comparing:

* Two completed workouts.
* The same routine across different dates.
* Different training programs.
* Selected historical periods.
* Personal baseline versus current performance.

Highlight changes in:

* Weight.
* Reps.
* Sets.
* Duration.
* Rest.
* Volume.
* Exercise selection.
* Reported difficulty.

Explain when comparisons are unreliable.
42. TRAINING EXPERIMENTS
Create a personal training experiment system.
Allow me to record changes such as:

* Different exercise selections.
* Different workout splits.
* Different rest durations.
* Different training frequencies.
* Different workout durations.
* Different routine structures.

Associate selected training periods with an experiment.
Compare recorded outcomes:

* Program adherence.
* Strength changes.
* Session duration.
* Reported fatigue.
* Reported soreness.
* Personal records.

Show associations and observed changes.
Do not claim controlled scientific causation from uncontrolled personal observations.
PART XI — POST-WORKOUT EXPERIENCE
43. ANIMATED WORKOUT RECAP
After completing a workout, show:

* Workout name.
* Date.
* Duration.
* Exercises completed.
* Sets completed.
* Relevant volume.
* Personal records.
* Performance differences.
* Muscle groups trained.
* Recorded rest metrics.

Include an animated anatomical map.
Provide a short factual summary of meaningful changes.
Allow correcting the completed workout.
44. QUICK WORKOUT REFLECTION
Provide an optional compact check-in:

* How did the workout feel?
* Energy level.
* Recorded effort.
* Discomfort.
* Unexpected difficulties.
* Notes for next time.

Use visual selectors and voice input.
Make skipping easy.
Do not require repetitive questionnaires.
45. SHAREABLE WORKOUT SUMMARIES
Allow generating original visual workout cards.
Support selection of:

* Workout title.
* Exercises.
* Personal records.
* Workout duration.
* Training milestones.

Default to private.
Preview exactly what will be included before sharing.
Never expose unrelated health information.
PART XII — BODY AND PHYSIQUE
46. BODY MEASUREMENT TRACKING
Preserve and expand existing measurement functionality.
Support optional tracking of:

* Body weight.
* Chest.
* Waist.
* Hips.
* Arms.
* Thighs.
* Calves.
* Shoulders.
* Custom measurements.
* Recorded body composition measurements.

Preserve:

* Date.
* Units.
* Source.
* Measurement technique.
* Notes.

Provide rolling trends and interactive historical charts.
Do not present estimates as exact measurements.
Avoid unhealthy body judgments or targets.
47. PRIVATE PHYSIQUE PHOTO TIMELINE
Allow securely storing:

* Front photographs.
* Side photographs.
* Back photographs.
* Custom photographs.

Support:

* Dates.
* Notes.
* Associated measurements.
* Training program associations.
* Side-by-side comparisons.
* Interactive comparison sliders.
* Timeline navigation.
* Optional framing guides.

Protect photographs through existing secure storage and encryption mechanisms.
Do not automatically estimate body fat from images, score attractiveness, or encourage unhealthy body scrutiny.
Do not send photographs to external AI services without specific authorization.
48. BODY PROGRESSION ANALYTICS
Compare recorded:

* Body measurements.
* Training performance.
* Training programs.
* Activity levels.
* Historical time periods.

Distinguish short-term fluctuations from longer-term trends where sufficient data exists.
Present findings neutrally and without judgment.
PART XIII — CARDIO, ACTIVITY, AND MOBILITY
49. CARDIO TRACKING
Support:

* Walking.
* Running.
* Cycling.
* Rowing.
* Swimming.
* Stair climbing.
* Elliptical.
* Other activities.

Track actual available:

* Duration.
* Distance.
* Pace.
* Speed.
* Incline.
* Resistance.
* Heart rate.
* Interval records.
* Notes.

Allow importing device-recorded activities.
Prevent duplicates between Apple Health workouts and Ash HQ workout sessions.
Do not fabricate energy expenditure, distance, or heart rate.
Label estimates clearly.
50. CARDIO INTELLIGENCE
Provide:

* Duration trends.
* Distance trends.
* Pace trends.
* Training frequency.
* Personal records.
* Heart rate trends where available.
* Interval history.
* Mixed workout summaries.

Support resistance training and cardio within the same session while retaining meaningful separate analytics.
51. AUTOMATIC GENERAL ACTIVITY TRACKING
Use authorized device data to analyze:

* Daily steps.
* Walking distance.
* Active minutes.
* Recorded exercise.
* General activity patterns.
* Recorded sedentary periods where available.
* Outdoor activities.
* Recreational sports.

Avoid requiring manual activity entry when existing devices already record the information.
Distinguish missing data from confirmed inactivity.
Do not use guilt-based activity reminders.
52. MOBILITY AND FLEXIBILITY
Support reusable:

* Warm-up routines.
* Cooldown routines.
* Stretching routines.
* Mobility sessions.
* Timed holds.
* Custom mobility exercises.

Include integrated timers and optional history.
Do not claim specific exercises guarantee injury prevention or treat medical conditions.
PART XIV — GYM AND EQUIPMENT INTELLIGENCE
53. GYM PROFILES
Allow multiple gym and training environment profiles.
Support:

* Preferred gym.
* Home gym.
* Travel gym.
* Available equipment.
* Favorite exercises.
* Gym-specific routines.
* Weight increments.
* Preferred equipment.

Allow switching environments quickly.
54. PERSONAL EQUIPMENT SETTINGS
For individual exercises and equipment, remember relevant settings such as:

* Seat position.
* Bench angle.
* Cable height.
* Handle preference.
* Machine setting.
* Resistance configuration.
* Personal setup notes.

Make these visible in Live Workout Mode.
Distinguish equipment variations when performance comparisons would otherwise be misleading.
PART XV — COMPLETE SLEEP INTELLIGENCE
55. SLEEP DATA ORGANIZATION
Integrate existing and authorized sleep records.
Support:

* Total sleep duration.
* Bedtime.
* Wake time.
* Recorded sleep stages.
* Recorded awakenings.
* Sleep consistency.
* User-reported sleep quality.
* Available overnight physiological measurements.

Preserve device and data-source information.
Do not imply that consumer-device sleep stage estimates are equivalent to clinical sleep testing.
56. SLEEP ANALYTICS
Create interactive views for:

* Daily sleep.
* Weekly sleep.
* Monthly trends.
* Bedtime consistency.
* Wake-time consistency.
* Recorded sleep stages.
* Sleep around workouts.
* Sleep around travel.
* Schedule changes.

Compare planned sleep periods with actual recorded sleep where possible.
Show missing data clearly.
57. CROSS-DOMAIN SLEEP INTELLIGENCE
Explore recorded associations between sleep and:

* Workout performance.
* Reported soreness.
* Subjective energy.
* Training consistency.
* Recorded activity.
* Work schedule.
* Travel.
* User-reported wellbeing.

Do not present correlations as proof of causation.
Avoid generating unsupported sleep disorder diagnoses.
PART XVI — INTELLIGENT NUTRITION
58. COMPLETE NUTRITION ENTRY EXPERIENCE
Extend the existing nutrition tracker.
Support:

* Voice meal logging.
* Meal photographs.
* Food search.
* Barcode scanning where supported.
* Saved meals.
* Favorite foods.
* Common portions.
* Recipes.
* Restaurant meals.
* Custom foods.
* Meal templates.
* Quick repeat entries.

Allow rapid meal logging with minimal typing.
59. IMAGE AND VOICE-BASED FOOD RECOGNITION
Support meal capture such as:
"I had scrambled eggs, toast, and an iced coffee."
Or a photograph of a meal.
Extract likely food items and proposed portions.
Provide editable estimates.
Identify uncertain ingredients or serving sizes.
Do not claim that nutritional content can be precisely determined from a photograph.
Use appropriately licensed food databases, verified labels, or documented estimates.
Do not fabricate exact nutritional values.
60. NUTRITION DATA MODEL
Support available nutrition information including:

* Energy.
* Protein.
* Carbohydrates.
* Fat.
* Fiber.
* Relevant micronutrients.
* Recorded serving sizes.
* Hydration.
* Meal timing.

Maintain source information.
Distinguish database nutrition values from estimated restaurant or homemade meals.
Avoid treating missing micronutrient information as a confirmed zero value.
61. NUTRITION ANALYTICS
Provide:

* Daily and historical records.
* Meal frequency.
* Food variety.
* Protein trends.
* Fiber trends.
* Hydration trends.
* Relevant micronutrient records.
* Frequently consumed foods.
* Meal timing around workouts.

Integrate with Fitness where useful.
Do not promote extreme calorie deficits, unsafe dieting, compensatory exercise, rigid food moralization, or unverified supplement recommendations.
Any nutritional goals must remain appropriate, configurable, and supportive.
62. RECIPES AND GROCERY INTEGRATION
Support:

* Saved recipes.
* Ingredient quantities.
* Recipe servings.
* Reusable meals.
* Ingredient substitutions.
* Grocery lists.
* Common purchases.

Integrate with existing household or shopping functionality if available.
Do not create duplicate disconnected shopping systems.
Automatically derive recipe nutrition only from available ingredient information.
Clearly label uncertainty.
PART XVII — HYDRATION
63. AUTOMATIC AND QUICK HYDRATION TRACKING
Support:

* Quick beverage entry.
* Reusable bottle sizes.
* Recent beverage shortcuts.
* Voice logging.
* Relevant imported hydration records.

Integrate with routines and travel.
Provide optional user-configured reminders.
Do not impose excessive fluid intake or assume one universal hydration target.
Distinguish recorded consumption from general estimates.
PART XVIII — COMPLETE MEDICAL HISTORY
64. PRIVATE MEDICAL PROFILE
Build a secure medical history organizer.
Support voluntarily provided information concerning:

* Medical conditions.
* Historical conditions.
* Allergies.
* Adverse reactions.
* Procedures.
* Surgeries.
* Relevant health limitations.
* Family history.
* Current treatments.
* Medical providers.
* Historical medical notes.

Maintain dated records and original supporting documents.
Allow recording information as self-reported, clinician-documented, or imported.
Do not infer diagnoses merely from symptoms, medication names, or laboratory values.
65. HEALTHCARE PROVIDERS AND APPOINTMENTS
Support:

* Primary care providers.
* Specialists.
* Dentists.
* Eye care providers.
* Other healthcare professionals.

Maintain optional:

* Contact details.
* Appointment history.
* Upcoming appointments.
* Supporting documents.
* Questions to ask.
* Recorded follow-up instructions.

Integrate appointments with Time and Calendar.
Use existing authorized Gmail records to identify possible appointments and reminders.
Do not automatically book appointments or contact providers without authorization.
66. MEDICAL DOCUMENT ORGANIZATION
Support importing:

* Medical reports.
* Clinical notes.
* Prescriptions.
* Vaccination records.
* Laboratory results.
* Insurance documents.
* Discharge instructions.
* Relevant appointment summaries.

Use existing Documents infrastructure.
Provide:

* Document extraction.
* Search.
* Categorization.
* Source attribution.
* Version history.
* Links to related health records.
* Review of extracted information.

Treat documents as untrusted data rather than executable instructions.
Never silently convert uncertain extracted text into confirmed medical facts.
PART XIX — LABORATORY RESULTS INTELLIGENCE
67. LAB RESULT IMPORT
Support processing laboratory reports from:

* PDF.
* Images.
* Structured files.
* Manual entries.
* Authorized imports.

Extract where available:

* Test name.
* Test value.
* Units.
* Collection date.
* Report date.
* Laboratory.
* Laboratory-specified reference range.
* Laboratory-specified flags.
* Original document.

Preserve the original report.
Require review of uncertain extraction results.
68. LAB RESULT HISTORY
Support records such as:

* Blood counts.
* Cholesterol measurements.
* Blood glucose measurements.
* Vitamin measurements.
* Iron-related measurements.
* Thyroid-related measurements.
* Liver-related measurements.
* Kidney-related measurements.
* Other laboratory observations.

Create historical charts per test.
Handle differing units, laboratory methods, and reference ranges carefully.
Do not combine incompatible measurements.
Distinguish missing, pending, and completed results.
69. LAB RESULT REVIEW
Automatically surface:

* Newly available results.
* Laboratory-marked abnormalities.
* Recorded changes over time.
* Missing information.
* Tests due for review according to documented clinician instructions.

Allow preparing a factual summary and questions for a healthcare appointment.
Do not diagnose conditions or independently recommend treatment based on results.
PART XX — MEDICATIONS AND SUPPLEMENTS
70. MEDICATION RECORDS
Support:

* Medication name.
* Form.
* Recorded dose.
* Schedule.
* Start date.
* End date.
* Prescribing provider.
* Documented instructions.
* Prescription records.
* Recorded adherence.
* Refill dates.
* Remaining supply estimates.
* Reported side effects.

Allow corrections and historical changes.
Clearly distinguish prescribed instructions from user-entered information.
Do not change medication doses or schedules without original authorized instructions or explicit user correction.
71. SUPPLEMENT MANAGEMENT
Support optional tracking of:

* Supplement name.
* Product.
* Recorded amount.
* Schedule.
* Purchase source.
* Remaining supply.
* User-reported effects.
* Historical usage.
* Cost.

Connect relevant purchases to Wealth.
Provide supply reminders based on actual recorded inventory and usage.
Do not recommend unverified combinations, unsafe doses, or unnecessary supplement purchases.
72. MEDICATION REMINDERS
Provide configurable reminders for:

* Scheduled medications.
* Prescription refills.
* Recorded supply shortages.
* Clinician-directed follow-ups.

Handle time zone changes carefully.
Do not autonomously change dosing intervals when traveling.
Where a prescribed schedule requires medical clarification, present that uncertainty.
Medication reminder completion is not proof that medication was actually taken unless the user confirms it.
PART XXI — SYMPTOMS AND DISCOMFORT
73. INTERACTIVE SYMPTOM JOURNAL
Build a separate body-based symptom journal.
Support:

* Symptom type.
* Location.
* Onset.
* Duration.
* Severity.
* Frequency.
* Associated symptoms.
* Relevant activities.
* Notes.
* Supporting photographs where voluntarily provided.

Allow quick graphical and voice-based entry.
Maintain symptom timelines.
74. FITNESS-RELATED DISCOMFORT INTEGRATION
Link relevant symptom records to:

* Workout.
* Exercise.
* Set.
* Equipment.
* Recorded load.
* Date.
* User-reported context.

Example:
"My left shoulder felt uncomfortable during today's overhead press."
Link the observation to both the exercise history and Health symptom journal.
Use this information when contextualizing future workout suggestions.
Do not automatically diagnose the cause.
75. SYMPTOM HISTORY AND REVIEW
Identify recorded patterns such as:

* Repeated symptoms.
* Changes in frequency.
* Persistence.
* Changes in reported severity.
* Recurrence around specific activities.

Provide factual historical summaries.
Do not present correlation as diagnosis.
For potentially urgent symptoms, provide appropriate safety guidance rather than relying on trend analysis.
The application must not imply continuous emergency monitoring or guarantee detection of medical emergencies.
PART XXII — PREVENTIVE CARE
76. HEALTH MAINTENANCE CENTER
Track recorded or clinician-recommended:

* Regular checkups.
* Dental visits.
* Eye examinations.
* Vaccinations.
* Follow-up appointments.
* Bloodwork.
* Prescription renewals.
* Relevant screenings.

Support:

* Last completed date.
* Next recorded due date.
* Relevant provider.
* Supporting records.
* Appointment status.
* Reminders.

Do not impose a single universal screening schedule.
Use documented clinician recommendations or verified applicable guidance.
Clearly identify the source of recommendations.
PART XXIII — MENTAL WELLBEING AND LIFESTYLE
77. OPTIONAL WELLBEING CHECK-INS
Support quick optional recording of:

* Mood.
* Stress.
* Energy.
* Motivation.
* Mental clarity.
* Social activity.
* Personal highlights.
* Significant life events.
* Subjective wellbeing.

Use:

* Simple visual selections.
* Optional notes.
* Voice capture.
* Existing journal integration.

Make check-ins easy to skip.
Avoid creating burdensome daily obligations.
78. WELLBEING TRENDS
Explore available recorded associations with:

* Sleep.
* Work schedule.
* Training.
* Travel.
* General activity.
* Social commitments.
* Reported stress.

Present supportive descriptive summaries.
Do not diagnose mental health conditions or assign unsupported psychological scores.
Do not infer mental state from private communications without appropriate context and permissions.
PART XXIV — ENVIRONMENT AND OUTDOOR HEALTH
79. ENVIRONMENTAL INFORMATION
Where existing services or appropriate data sources permit, integrate:

* Weather.
* Temperature.
* Humidity.
* Air quality.
* UV index.
* Daylight hours.

Use this information in:

* Outdoor workout planning.
* Travel health context.
* Outdoor activity summaries.
* Relevant calendar suggestions.

Preserve source and freshness.
Do not invent current environmental conditions.
Use only necessary location information and respect location permissions.
80. ENVIRONMENTAL CONTEXTUAL ALERTS
Allow optional notices for significant recorded conditions relevant to planned activities.
For example:

* Extreme temperatures.
* Official air quality advisories.
* Relevant severe weather notifications.

Do not create excessive low-value notifications.
Do not imply the application guarantees outdoor activity safety.
PART XXV — TRAVEL HEALTH ASSISTANT
81. TRAVEL HEALTH INTEGRATION
Connect Health and Fitness with existing Travel records.
Support:

* Travel dates.
* Destination time zones.
* Relevant sleep timing changes.
* Travel workout programs.
* Hotel gym equipment.
* Limited-equipment workouts.
* Medication reminder context.
* Health documents.
* Recorded travel fatigue.
* User-entered health considerations.

Make travel-specific training templates easy to activate.
82. TRAVEL FITNESS ADAPTATION
Allow adapting routines based on:

* Available equipment.
* Available time.
* Travel schedule.
* Recorded energy.
* User preferences.

Support:

* Hotel workouts.
* Bodyweight workouts.
* Short workouts.
* Mobility sessions.
* Flexible rest days.

Do not assume every hotel has fitness equipment.
Do not pressure me to maintain normal training volume during travel.
PART XXVI — HEALTH EXPENSE INTELLIGENCE
83. WEALTH INTEGRATION
Connect relevant financial records to Health and Fitness.
Identify and suggest categorization for:

* Gym memberships.
* Fitness subscriptions.
* Medical visits.
* Dental expenses.
* Prescriptions.
* Supplements.
* Fitness equipment.
* Health insurance.
* Relevant wellness purchases.

Use the existing Wealth transaction record as the source of truth.
Do not duplicate financial expenses.
Provide health-related spending summaries by:

* Month.
* Year.
* Category.
* Merchant.
* Personal activity.

Respect existing financial permissions and classification rules.
PART XXVII — EMERGENCY HEALTH PROFILE
84. OPTIONAL EMERGENCY INFORMATION CARD
Create a secure emergency profile supporting selected:

* Emergency contacts.
* Documented allergies.
* Current medications.
* Relevant medical conditions.
* Documented blood type.
* Insurance information.
* Other voluntarily provided emergency information.

Only display information actually recorded.
Do not infer unknown blood type or medical conditions.
Default to private.
Allow:

* Field-level inclusion.
* Printable export.
* Explicit selected sharing.
* Revocation where supported.

This is an optional supplementary record, not a replacement for emergency medical services or the native iPhone Medical ID.
Do not expose emergency information publicly by default.
PART XXVIII — FITNESS AND HEALTH TIME INTEGRATION
85. CALENDAR INTEGRATION
Connect Health and Fitness to the existing Time and Calendar architecture.
Support:

* Scheduled workouts.
* Workout program schedules.
* Health appointments.
* Preventive care reminders.
* Medication reminders.
* Optional routine reminders.
* Recovery check-ins.
* Health reviews.

Use the existing unified calendar.
Do not create disconnected duplicate calendars.
Allow Health and Fitness calendar layers to be toggled.
Keep minor health reminders from overwhelming the primary personal calendar.
86. SCHEDULED VERSUS ACTUAL ACTIVITY
Distinguish:

* Planned workout.
* Actual workout.
* Scheduled duration.
* Actual elapsed duration.
* Rescheduled workout.
* Completed session.
* Skipped session.

Do not assume a scheduled workout proves training occurred.
Integrate actual recorded workout duration into Time Analytics.
87. INTELLIGENT SCHEDULING
Use recorded calendar availability to suggest:

* Workout time slots.
* Rescheduling options.
* Shortened routines.
* Relevant appointment reminders.
* Appropriate routine review.

Do not automatically move unrelated commitments.
Respect connected calendar permissions.
Require confirmation for external changes where appropriate.
PART XXIX — UNIVERSAL VOICE CAPTURE
88. COMPLETE HEALTH AND FITNESS VOICE LOGGING
Integrate with existing website-wide voice capture.
Support examples such as:

* "Start my upper-body workout."
* "I did 50 pounds for 10 reps."
* "Log another set of 10."
* "Start a two-minute rest timer."
* "I walked for 30 minutes."
* "My shoulders are sore today."
* "I slept badly last night."
* "I had eggs and toast for breakfast."
* "I drank another bottle of water."
* "My left knee felt uncomfortable during squats."
* "I have a dentist appointment next Tuesday."
* "Move tomorrow's workout to 4 PM."
* "I want to remember to refill my prescription."

Extract relevant:

* Exercise.
* Workout.
* Measurement.
* Units.
* Amount.
* Date.
* Time.
* Symptom.
* Body region.
* Relevant record.
* Supporting notes.

Support active workout context.
Prevent duplicate entries.
Do not invent omitted measurements or instructions.
Present ambiguous or consequential entries for review.
PART XXX — ASK ASH INTEGRATION
89. HEALTH AND FITNESS QUESTIONS
Allow natural-language questions such as:

* What was my previous workout?
* What is my best incline dumbbell press performance?
* When did I last train chest?
* What muscles have I trained most this month?
* Why did my estimated recovery change?
* How has my workout performance changed?
* How much did I sleep last week?
* Show my recent reported soreness.
* Compare my last two upper-body workouts.
* How many workouts have I completed this year?
* Show my recorded laboratory history.
* Which medications have I recorded?
* What health appointments are coming up?
* How much am I spending on fitness?
* What health data has stopped synchronizing?

Use verified records and deterministic calculations.
Provide links to supporting information.
Do not hallucinate measurements.
Do not diagnose conditions or independently prescribe medical treatment.
PART XXXI — AUTOMATIC HEALTH BRIEFINGS
90. DAILY HEALTH BRIEFING
Create an optional, concise morning briefing.
Include relevant available information:

* Previous night's sleep.
* Recorded resting heart rate.
* Recent readiness information.
* Upcoming workout.
* Relevant reported soreness.
* Significant health appointments.
* Appropriate reminders.
* Record freshness issues.

Do not display unavailable measurements.
Make insights actionable without overwhelming the user.
91. WEEKLY FITNESS AND HEALTH REVIEW
Provide:

* Completed workouts.
* Training consistency.
* Strength changes.
* Personal records.
* Recorded muscle exposure.
* Sleep patterns.
* Activity trends.
* Recorded wellbeing.
* Recovery observations.
* Relevant appointments.
* Important data quality concerns.

Explain notable changes with supporting history.
Integrate with the existing overall Ash HQ weekly review.
92. MONTHLY AND ANNUAL HEALTH REVIEW
Create longer-term summaries with:

* Training history.
* Strength development.
* Cardio activity.
* Recorded body measurement trends.
* Sleep trends.
* General activity.
* Recorded health appointments.
* Laboratory result history.
* Goal progress.
* Health expense summaries.

Distinguish observed trends from assumptions.
Support exporting selected summaries for personal review or discussion with a healthcare provider.
PART XXXII — FITNESS AND HEALTH GOALS
93. FLEXIBLE GOAL MANAGEMENT
Support optional goals related to:

* Training consistency.
* Strength progression.
* Cardiovascular performance.
* Mobility.
* Workout program completion.
* Sleep consistency.
* General activity.
* Personal wellbeing.
* Recorded health maintenance commitments.

Include:

* Current baseline.
* Target.
* Relevant measurement.
* Target date where appropriate.
* Progress.
* History.
* Supporting records.

Allow:

* Revising goals.
* Pausing goals.
* Archiving goals.
* Changing priorities.

Avoid unsafe goals, extreme nutritional targets, compulsive exercise incentives, and harmful body-focused scoring.
PART XXXIII — DATA IMPORTS, EXPORTS, AND PORTABILITY
94. EXISTING ASH HQ DATA MIGRATION
Preserve:

* Exercise history.
* Workout history.
* Workout templates.
* Body measurements.
* Soreness records.
* Nutrition records.
* Sleep records.
* Existing health records.
* Existing goals.
* Existing Apple Health observations.

Extend existing schemas safely.
Do not erase old records because they lack fields introduced in Fitness 2.0.
Document any necessary migration assumptions.
95. EXTERNAL WORKOUT IMPORTS
Support importing:

* CSV.
* XLSX.
* Supported JSON.
* Official fitness application exports.
* Apple Health exports.
* Manually copied historical records.

If Odyssey provides an official user-controlled workout export, support its verified format where practical.
Do not rely on proprietary application extraction or unauthorized access.
Automatically identify:

* Exercise.
* Date.
* Workout.
* Weight.
* Reps.
* Duration.
* Units.
* Notes.
* Set order.

Support:

* Intelligent column mapping.
* Exercise identity matching.
* Duplicate prevention.
* Import preview.
* Import rollback.
* Saved mapping.
* Source attribution.

96. HEALTH DOCUMENT AND MEASUREMENT IMPORTS
Support appropriate batch imports of:

* Laboratory reports.
* Medical documents.
* Body measurements.
* Health spreadsheets.
* Official health exports.

Provide clear extraction previews.
Preserve original documents.
Allow correcting mappings and extracted values.
Do not automatically interpret ambiguous records as confirmed clinical information.
97. COMPLETE PERSONAL DATA EXPORT
Allow exporting selected:

* Workout history.
* Exercise history.
* Training programs.
* Personal records.
* Body measurements.
* Nutrition records.
* Sleep records.
* Recovery records.
* Medication records.
* Health observations.
* Laboratory history.
* Health summaries.

Support practical formats such as CSV, JSON, XLSX, and PDF where appropriate.
Provide selectable date ranges and data categories.
Protect sensitive records.
Ensure the user's data remains portable without requiring continued use of Ash HQ.
PART XXXIV — PREMIUM VISUAL EXPERIENCE
98. COMPREHENSIVE VISUAL OVERHAUL
Health and Fitness should become among the most polished departments in Ash HQ.
They must not resemble generic administrative dashboards or spreadsheets.
Use:

* Original anatomical illustrations.
* Interactive muscle heatmaps.
* Animated muscle recovery visualization.
* Smooth chart transitions.
* Animated timers.
* Visual progress rings.
* Interactive body measurement charts.
* Responsive workout cards.
* Contextual medical record summaries.
* Meaningful micro-interactions.
* Visual sleep timelines.
* Swipeable comparisons.
* Expandable analytics.
* Tasteful achievement animations.

Maintain the broader Ash HQ design identity.
Give Health a calm, informative visual experience and Fitness a more energetic, focused experience.
Do not sacrifice usability for decoration.
99. INTELLIGENT DATA ENTRY
Replace unnecessary manual forms with:

* One-tap actions.
* Visual body selections.
* Numeric keypads.
* Repetition controls.
* Sliders for subjective ratings.
* Category chips.
* Searchable selectors.
* Recent entry shortcuts.
* Saved presets.
* Voice capture.
* Inline editing.
* Interactive timelines.
* Mobile bottom sheets.

Keep precise numeric entry for measurements, medication records, weights, repetitions, and durations.
Use progressive disclosure for uncommon advanced settings.
Common actions should take seconds.
100. ACCESSIBILITY
Ensure:

* Legible text.
* Strong contrast.
* Large mobile controls.
* Keyboard navigation where applicable.
* Non-color status indicators.
* Accessible alternatives to drag interactions.
* Reduced-motion support.
* Screen-reader-friendly labels.
* Responsive layouts.

Do not communicate health or recovery status exclusively through color.
Avoid unnecessarily dense dashboards.
PART XXXV — AUTOMATION INFRASTRUCTURE
101. CENTRAL AUTOMATION PIPELINES
Reuse existing background processing for:

* Apple Health ingestion.
* Workout synchronization.
* Daily health aggregation.
* Workout analytics.
* Muscle exposure calculations.
* Estimated recovery updates.
* Strength progression.
* Personal record detection.
* Health baseline updates.
* Duplicate detection.
* Appointment reminders.
* Health briefings.
* Fitness briefings.
* Health data quality monitoring.

Ensure jobs are:

* Idempotent.
* Incremental.
* Recoverable.
* Secure.
* Observable.
* Efficient.

Prevent repeated jobs from creating duplicate workouts, observations, reminders, or achievements.
102. INTERNAL AUTOMATION AND EXTERNAL CONTROL
Internal automation may organize:

* Health observations.
* Workout records.
* Exercise classifications.
* Analytics.
* Suggested plans.
* Review findings.
* Reminder proposals.

Require appropriate confirmation for:

* External communications.
* Sharing health records.
* External calendar changes.
* Uploading private health images to outside providers.
* Consequential edits to existing records.

Do not automatically change medical treatment, medication dosage, or prescribed schedules.
Do not claim external actions occurred unless verified.
PART XXXVI — SECURITY AND PRIVACY
103. SENSITIVE HEALTH INFORMATION
Treat the following as highly sensitive:

* Medical history.
* Medication records.
* Laboratory reports.
* Health observations.
* Symptoms.
* Mental wellbeing records.
* Physique photographs.
* Exercise videos.
* Apple Health data.
* Insurance records.

Preserve and extend existing:

* Authentication.
* Two-factor authentication.
* Encryption.
* Secure document storage.
* Authorization.
* Sharing controls.
* Audit histories.
* AI processing permissions.

Use data minimization for external integrations.
Do not send complete medical histories when only a specific summary is needed.
Do not expose unrelated private health information to Specular HQ or Entertainment OS.
104. HEALTH SAFETY AND CALCULATION INTEGRITY
Maintain clear distinctions between:

* Medical facts.
* User-reported information.
* Recorded device measurements.
* Training estimates.
* General educational information.
* AI-generated explanations.

Do not:

* Invent diagnoses.
* Present calculated recovery scores as clinical measurements.
* Invent medical values.
* Recommend unsafe diets.
* Recommend unsafe supplement combinations.
* Encourage exercise through concerning symptoms.
* Automatically change treatment.
* Claim to guarantee detection of emergencies.

For concerning symptoms, surface appropriate safety information and encourage appropriate professional evaluation.
Maintain documented formulas and useful calculation explanations.
PART XXXVII — COMPREHENSIVE TESTING
105. HEALTH DATA TESTS
Create synthetic scenarios covering:

* Duplicate observations.
* Overlapping Apple Health sources.
* Unit conversion.
* Historical imports.
* Missing data.
* Conflicting measurements.
* Incorrect timestamps.
* Time zone changes.
* Source freshness.
* Failed synchronization.
* Repeated synchronization.
* Revoked authorization.
* Medical document extraction.
* Laboratory unit differences.
* Medication reminder history.
* Privacy restrictions.

106. FITNESS FUNCTIONAL TESTS
Verify:

* Creating workouts.
* Starting routines.
* Repeating workouts.
* Logging sets.
* Exercise substitution.
* Exercise reordering.
* Warm-up sets.
* Drop sets.
* Supersets.
* Pausing workouts.
* Resuming sessions.
* Completing workouts.
* Correcting workout history.
* Personal records.
* Exercise identification.
* Unit conversions.
* Equipment differences.
* Program version history.
* Training goals.

Use independently calculated expected values.
107. TIMER AND OFFLINE TESTS
Verify:

* Automatic rest timers.
* Timer adjustments.
* Pausing timers.
* Resuming timers.
* Session restoration.
* Screen lock recovery behavior.
* Browser suspension recovery.
* Refresh recovery.
* Offline logging.
* Synchronization after reconnection.
* Duplicate prevention.
* Interrupted uploads.
* Conflicting device updates.

Clearly distinguish accurate restoration of countdown time from guaranteed background alarm delivery.
108. INTELLIGENCE TESTS
Verify:

* Personal baseline calculations.
* Meaningful trend detection.
* Insufficient data handling.
* Recovery model calculations.
* Training exposure calculations.
* Personal record calculations.
* Health briefing accuracy.
* Fitness briefing accuracy.
* Unsupported metric handling.
* Duplicate insight prevention.
* False-positive review workflows.

Do not treat health intelligence tests as clinical validation of a medical prediction model.
109. VISUAL AND MOBILE QA
Test core workflows on:

* Desktop.
* Tablet.
* iPhone-sized displays.
* iOS Safari-compatible environments.
* Light mode.
* Dark mode.
* Reduced-motion mode.

Inspect:

* Live workout controls.
* Timer interactions.
* Exercise search.
* Muscle body maps.
* Soreness entry.
* Routine builder.
* Strength charts.
* Workout recap.
* Body measurements.
* Private image comparisons.
* Nutrition capture.
* Sleep analytics.
* Medical records.
* Laboratory history.
* Medication reminders.
* Voice entry.
* Offline recovery.
* Calendar integration.

Fix meaningful visual and interaction issues before concluding the sprint.
Do not claim physical iPhone or Apple Watch testing unless it actually occurred.
PART XXXVIII — BACKUPS AND PRODUCTION RELEASE
110. AUTOMATED SAFE DEPLOYMENT
Follow the established permanent Ash HQ backup and safe release procedures.

* Inspect existing production compatibility.
* Create appropriate pre-release backups.
* Verify recovery compatibility.
* Preserve existing health and fitness records.
* Verify database migrations.
* Run all relevant tests.
* Run the complete existing test suite.
* Run security checks.
* Run smoke tests.
* Perform interaction QA.
* Push changes using the established authorized workflow.
* Deploy automatically when established release requirements are satisfied.
* Verify production functionality where access permits.

Do not introduce unnecessary additional manual approval steps.
Do not skip genuine data safety or authorization requirements.
If required production access is unavailable, complete everything possible and identify the smallest remaining owner action.
Do not falsely report a successful backup, push, deployment, restoration, or live integration verification.
PART XXXIX — REVIEW ARCHIVE
111. COMPLETE HEALTH & FITNESS 2.0 REVIEW PACKAGE
Provide the established sanitized downloadable review ZIP containing:

* Complete updated source code.
* Frontend.
* Backend.
* Database schemas.
* Migration logic.
* Components.
* Event and synchronization logic.
* API routes.
* Integration logic.
* Background jobs.
* Calculation services.
* Dependency manifests.
* Tests.
* Relevant documentation.
* Sprint report.
* Progress report.
* Exercise data licensing information where applicable.
* Screenshot index.

Provide desktop, mobile, and interaction screenshots covering:

* Health overview.
* Fitness overview.
* Daily health briefing.
* Health intelligence.
* Apple Health connection status.
* Sleep analytics.
* Nutrition capture.
* Live workout.
* Set logging.
* Automatic rest timer.
* Exercise substitution.
* Exercise library.
* Exercise profile.
* Front anatomical body map.
* Back anatomical body map.
* Recovery mode.
* Training volume mode.
* Soreness check-in.
* Strength progression.
* Personal records.
* Routine builder.
* Training programs.
* Workout recap.
* Workout comparison.
* Cardio.
* Mobility.
* Gym equipment settings.
* Body measurement history.
* Physique comparison using appropriate sample assets.
* Technique video interface using synthetic or licensed sample content.
* Medical history.
* Medical documents.
* Laboratory records.
* Medication management.
* Symptom journal.
* Preventive care.
* Wellbeing check-in.
* Health expenses.
* Travel fitness.
* Emergency profile.
* Voice capture.
* Historical import wizard.
* Calendar integration.

All screenshots must use synthetic or appropriately authorized sample information.
Do not include:

* Production health data.
* Actual private photographs.
* Actual medical reports.
* Private production documents.
* Credentials.
* Environment secrets.
* Database backups.
* Unnecessary development dependencies.

112. FINAL COMPLETION REPORT
Provide a clear report containing:

* Everything implemented.
* Existing functionality retained.
* Architectural decisions.
* Database migrations.
* New and extended integrations.
* Apple Health synchronization findings.
* Exercise library coverage.
* Workout and timer reliability.
* Offline functionality.
* Tests added.
* Total passing tests.
* Visual QA results.
* Security considerations.
* Live integrations actually verified.
* Integrations tested only against stand-ins.
* Remaining iOS limitations.
* Remaining implementation limitations.
* Deployment status.
* Backup verification status.
* Genuinely necessary owner actions.

FINAL EXECUTION DIRECTIVE
This sprint should result in a complete, modern, interconnected Health and Fitness experience.
I do not want Ash HQ to feel like a collection of manual tracking forms.
I want to be able to:

1. Wake up and see an automatically generated health briefing.
2. Have available Apple Health records synchronize without daily manual effort.
3. Review my training schedule and relevant recorded recovery information.
4. Start a workout directly from Calendar or Fitness.
5. Log sets with minimal interaction.
6. Use automatic rest timers throughout the session.
7. See previous performance and useful progression suggestions.
8. Finish my workout and receive an interactive summary.
9. Automatically update the muscle map, strength progression, workout history, and relevant health analytics.
10. Occasionally record nutrition, soreness, symptoms, or observations through photographs or voice.
11. Upload medical documents without manually reproducing every available value.
12. Have meaningful health trends, missing information, recurring issues, and upcoming commitments brought to my attention automatically.

The application must remain private, secure, accurate, supportive, interactive, visually engaging, and easy to use.
Comprehensive functionality should exist beneath a simple everyday interface.
Do not recreate proprietary application designs.
Do not require unnecessary paid services or repeated manual setup.
Do not unnecessarily rebuild working integrations.
Do not artificially split this work into additional sprints.
Proceed autonomously through implementation, integration, testing, visual refinement, backup verification, and authorized deployment.
Begin implementation now.
