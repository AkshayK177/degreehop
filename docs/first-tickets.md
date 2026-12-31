# First 12 tickets

Tickets 1 to 10 are in build order. Tickets 11 and 12 were added later. Ticket 11 can start any time after 5. Ticket 12 comes after 6 and before 7. To create them, give Claude Code this prompt from the project folder:

> Use the product-manager agent to read docs/first-tickets.md and create these 12 tickets in my Jira project, in this order. Check for duplicates first. Link each ticket to the ones it depends on, if my Jira project supports links. Then list the ticket keys.

---

## 1. Finish the project setup

**Goal:** The project uses the DegreeHop name and can be published as a static website.

**Acceptance criteria**
1. The old names `major-planner` and `waypoint` appear nowhere in the project except in this file and the note about Jira in `CLAUDE.md`.
2. `web.output` in `app.json` is `static`.
3. `npx expo export -p web` finishes without errors and creates `dist/`.
4. The starter app opens on the web and in the iPhone simulator.

**Not included:** Final icon or colors.

**Depends on:** Nothing

---

## 2. Run tests automatically on every change

**Goal:** Mistakes are caught before they reach `main`.

**Acceptance criteria**
1. `npm test` runs a test in `tests/` and passes.
2. GitHub Actions runs the type check, style check and tests on every pull request.
3. A pull request with a failing test shows as failing. Confirm this once with a deliberate failure, then remove it.
4. The workflow has read-only permissions and uses no secrets.

**Not included:** Publishing the website.

**Depends on:** 1

---

## 3. Define and check the rule format

**Goal:** A badly formed requirement file can't reach a student.

**Acceptance criteria**
1. TypeScript types match `docs/rule-format.md`.
2. A check runs on every file in `data/rules/` as part of `npm test`.
3. The check fails for: a missing source link, a missing checked date, an unknown requirement type, a repeated `id`, or a `sourceId` that doesn't exist.
4. The check fails if a rule is `approved` without `approvedBy` and `approvedOn`.
5. The Statistics & Computer Science draft passes the check.

**Not included:** Checking whether the requirement itself is true. Only a person can do that.

**Depends on:** 2

---

## 4. Calculate the GPA needed to reach a target

**Goal:** A student can see what average they need over their planned hours.

**Acceptance criteria**
1. Given a 3.50 GPA over 45 hours, a 3.67 target and 15 planned hours, the result is 4.18 and is marked as not reachable on a 4.0 scale.
2. With 30 planned hours instead, the result is 3.925 and is marked as reachable.
3. A student with 0 completed hours gets a correct result.
4. Zero planned hours gives a clear message, not an error.
5. Values are compared before rounding.

**Not included:** Screens or predicted grades.

**Depends on:** 2

---

## 5. Check a student's record against one major

**Goal:** The engine explains, requirement by requirement, where a student stands for Statistics & Computer Science.

**Acceptance criteria**
1. Each course and GPA requirement returns met, not met or check with an advisor, with the reason and the source.
2. CS 222 never counts toward the two CS courses.
3. An A- counts and a B+ doesn't for the CS courses.
4. STAT 400 and MATH 463 count as one course, not two.
5. A CS course that isn't on the list returns "check with an advisor" only when it could complete the requirement.
6. A 3.666 GPA doesn't meet a 3.67 minimum.
7. A rule that isn't `approved` returns "not verified."
8. Session, portfolio and timing items appear as things to do, not as met.

**Not included:** Other majors or screens.

**Depends on:** 3

---

## 6. Save a student's record on their device

**Goal:** A student's courses, GPA and GPA hours can be saved, changed and deleted on their device without losing or guessing anything.

**Acceptance criteria**
1. Courses can be added, edited and removed with a grade, credit hours, term and where each was taken. Every grade option in `src/engine/student-record.ts` can be saved.
2. "cs225", "CS 225" and "CS-225" are treated as the same course.
3. Where a course was taken is saved as not answered until the student answers.
4. A GPA and GPA hours can be saved without any courses. The GPA is never rounded, and a missing value never becomes 0.
5. The school name and a version number are saved with the record.
6. A saved record that is damaged or from a newer version is never overwritten.
7. Changes made in two browser tabs don't silently overwrite each other.
8. Deleting everything removes the record and confirms that it is gone.
9. An iPhone backup can include the record.

**Design:** `docs/designs/way-6-enter-record.md`, part 1

**Not included:** The entry screen, which is ticket 12. Importing a transcript.

**Depends on:** 2, 5

---

## 7. Show the results for a major

**Goal:** A student understands where they stand within seconds of opening the results.

**Acceptance criteria**
1. The screen shows what's met, what isn't and what needs an advisor, using words and icons as well as color.
2. Each requirement shows its official link and checked date.
3. A student can enter their planned GPA hours, with a minimum of 1. The GPA needed to reach the minimum is shown with the word "about" beside it, along with the assumptions behind it.
4. The screen says that meeting the minimum doesn't guarantee a place and that DegreeHop is unofficial.
5. A rule that isn't approved shows a "Not verified" state. It lists the requirements without any results and never looks like a verified rule.
6. It is readable on a phone and a laptop, in light and dark mode.
7. Akshay has approved a rule before the screen shows it as verified.

**Not included:** Simulations, earnings or comparing majors.

**Depends on:** 4, 5, 6, 12

---

## 8. Add the other four UIUC majors

**Goal:** DegreeHop covers all five UIUC launch majors.

**Acceptance criteria**
1. Mathematics & Computer Science, Computer Science + Economics, Statistics, and Economics each have two independent readings, from backend and QA.
2. Every difference between the readings is listed in a ticket.
3. The number of differences, tokens used and Akshay's time are recorded for the accuracy experiment.
4. Akshay has read the official page and approved each rule by hand.
5. CS + Economics includes the ECON change that applies to students applying in spring 2027 for fall 2027.

**Before adding any rule:** Settle how the rule format handles requirements that depend on the term, such as the ECON change in criterion 5. Update `docs/rule-format.md` and the format check to match.

**Before starting:** Akshay finishes the answer key for these four majors and keeps it outside the project folder. Run the single-agent reading for the experiment first.

**Not included:** UT Austin.

**Depends on:** 3, 5

---

## 9. Prepare UIUC grade data

**Goal:** DegreeHop has a small, clean file of past grade counts by course.

**Blocked until:** Akshay has written permission to use the dataset, or decides to request the records from the university.

**Acceptance criteria**
1. A Python script turns the original file into a small file of grade counts by course and term.
2. Instructor names are removed before anything is saved.
3. The original file isn't in the project.
4. The output records the source, download date, permission and terms covered.
5. The script reports how many rows it dropped and why.
6. The totals for three courses match a hand count.
7. The credit the dataset's author asked for is recorded.

**Not included:** UT Austin data or predictions.

**Depends on:** 2

---

## 10. Simulate a student's future GPA

**Goal:** A student sees a realistic range for their planned courses, not one guess.

**Acceptance criteria**
1. The engine runs 10,000 simulations and returns the middle 80% range and the share that reached the target.
2. The same seed gives the same result.
3. A student with few grades is adjusted less than a student with many.
4. Courses in the same semester share an effect, so the range isn't falsely narrow.
5. Courses with little or no data are clearly marked.
6. Results read like "In 6 of 10 simulations, this plan reached 3.67." Nothing calls it the student's personal chance.
7. Course grades through 2024 are used to predict 2025. The error is compared with each course's long-run average, and the result is recorded even if the simple average wins.
8. Every assumption is written in `src/engine/ASSUMPTIONS.md`.

**Not included:** Predicting admission.

**Depends on:** 4, 9

---

## 11. Approve the Statistics & Computer Science rule

**Goal:** Students can see verified requirements for Statistics & Computer Science, because Akshay has confirmed every field.

**Acceptance criteria**
1. The minimum grade for MATH 241 is resolved.
2. Whether CS 124 and CS 125 count toward the two CS courses is resolved.
3. The order of CS 233 and CS 241 is confirmed on the official page, and the note in `docs/designs/way-5-record-check.md` is updated.
4. Every requirement has a `locator`. Five are missing: `cs-courses`, `information-session`, `portfolio-application`, `apply-by-term` and `admitted-by-term`.
5. `docs/rule-format.md` says how to record an answer that comes by email instead of from an official page. Akshay decides this before any such answer goes into the rule.
6. Anything still unclear stays in `advisorQuestions`. Nothing is guessed.
7. Akshay sets the rule to `approved` by hand. No agent does.
8. QA updates the real-rule test in `tests/engine/check-record.test.ts` in the same pull request, and `npm test` passes.

**Not included:** Other majors or screens.

**Depends on:** 3, 5

---

## 12. Build the screen for entering courses and grades

**Goal:** A student can enter their record in a few minutes, and it stays on their device.

**Acceptance criteria**
1. A student can add, edit and remove courses with a grade, credit hours and term. Every grade option in `src/engine/student-record.ts` is offered.
2. The screen asks where each course was taken, with nothing preselected.
3. A student can enter a current GPA and GPA hours without listing every course. The screen asks for the GPA with every decimal place and explains the term "GPA hours."
4. The information is still there after closing and reopening, on both iPhone and web.
5. One clear button deletes everything, after asking to confirm.
6. No course or grade is sent over the network. QA confirms this by watching network activity.
7. The screen says where the record is saved, that a device backup may include it, and that a browser may delete it.
8. If the record can't be read or saved, the screen says so and never shows it as empty.
9. The screen works with VoiceOver and with a keyboard.
10. The Expo starter screens and the starter `README.md` are replaced with DegreeHop's own.

**Before building the screen:** Akshay approves a visual design.

**Design:** `docs/designs/way-6-enter-record.md`, part 2

**Not included:** Importing a transcript.

**Depends on:** 6
