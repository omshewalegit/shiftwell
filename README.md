# Shiftwell

[Open the live planner](https://shiftwell-ops-planner.pointyhaven16.chatgpt.site) · [Demo video, 4 min 04 sec](https://github.com/omshewalegit/shiftwell/raw/refs/heads/main/docs/walkthrough.mp4) · [Approach note](APPROACH.md) · [PDF](docs/approach.pdf)

A browser-based monthly roster for D2C operations. The January 2027 example opens with **1,284 of 1,285 positions filled**. The missing position is a whole morning of support for Drift Shoes. The manager can trace it to a weekly off and two occupied backups.

## Try the two decisions

Start with the sample month. The question-mark menu restores the sample if you've edited it.

1. **Check the plan.** Select **Generate roster**, inspect the preview and confirm. Rebuilding the supplied draft with the same inputs produces the same plan. In **Coverage**, filter to Bloom & Co. Support runs through Sunday 3 January and the public holiday on 14 January. Cart recovery closes on both dates. In **Rules**, Urban Thread requires two people on regular mornings, one on Sundays and three on 9 January.
2. **Handle a new absence.** In **Roster**, click Aanya Shah on 7 January. Choose **Add time off**. The preview lists two duties. Approve the leave. There are now three gaps. Resolve the Bloom & Co morning gap and choose **Repair day**. The proposal adds Naina Sharma in the morning and Aman Gupta in the afternoon. Apply it. Aanya stays on leave and the unrelated 19 January gap remains.
3. **Make a staffing decision.** Open **Coverage gaps** and inspect Drift Shoes on 19 January. Ira has a fixed off. Simran and Neil already cover other brands. In this fictional example the pod lead confirms Yash Verma has completed support training. Under **Team**, edit Yash, tick **Customer support** under relief skills and save. In **Roster**, open the gap again and assign Yash. His afternoon NDR job remains intact. Real qualifications must be confirmed before editing.
4. **Finalize and export.** Hard gaps now total zero. Review preference exceptions, finalize and export either the employee roster or the coverage audit. Edits reopen a final month. For another case, remove a person in a Coverage cell and try the replacement list.

## Run locally

Open `index.html` in a modern browser. A local HTTP origin is recommended for persistent storage.

```sh
python3 -m http.server 8000
```

Visit [localhost on port 8000](http://localhost:8000). There is no build step, external API, login, secret or environment file. The static runtime consists of the HTML, CSS, scripts, font, logo and licenses in this folder. Serve those files from any static host. All example names and assignments are fictional.

## Verification

The scheduler tests use only Node's standard library. The optional workflow test uses jsdom. Tested with Node 24.

```sh
node --test tests/engine.test.js
# To include the DOM workflow
npm ci
npm test
```

The engine suite includes 100 reproducible small cases checked against exhaustive enumeration, a counterexample to greedy matching, leap years, hard exclusions, overlap, date overrides, leave and minimum changes. The DOM workflow exercises the normal app handlers, including generation, finalization, undo, editing, onboarding and reset. It simulates dialog and scrolling APIs. It does not test browser layout or file downloads.

## How the system works

### 1. How are people, pods, brands and processes related?

A pod has a lead and groups employees and brands. A rule joins a brand, a reusable process and an AM or PM shift. Its owners are employee IDs. This many-to-many mapping supports a person covering several processes or even different brands. Additional relief skills are restricted to brands within the employee's pod. Direct allocations can cross pods. A date plan maps rule IDs to employee IDs. The UI derives individual and coverage views from this one plan.

### 2. How is a valid roster generated?

For each day and shift I compute integer demand, then build a flow network. Each available person has capacity one, eligibility edges connect them to duties, and each duty accepts up to its required count. The solver augments until no path remains, even when another assignment costs a preference. Residual edges allow it to move an earlier match. Among maximum-coverage solutions the cost favors retaining assignments during repairs, direct owners, preferred days off and then lower month-to-date workload, in that order.

A separate audit rechecks every proposed assignment for eligibility, absences, shift availability, duplicates, closures and excess capacity. Only passing assignments count. The audit compares each rule with its required count. Unfilled positions block finalization. The exact coverage guarantee is per shift under the stated model. Workload balancing across the month is a heuristic.

### 3. How are single and shared brands different?

The solver uses the same rule model for both. Twenty brands have one direct owner each. Five have two or three. The sample has 32 direct staff and eight relief employees across four pods. A shared brand still needs the correct process and headcount. One remaining person cannot satisfy a two-person requirement.

### 4. What if the sole owner is unavailable?

The leave preview traces actual scheduled duties over the requested dates. Approval removes affected duties and exposes the resulting gaps. The manager can review eligible people or compare a targeted repair. If no qualified backup exists, the gap stays visible. With a cross-brand employee, the same check spans every affected account.

### 5. How are conflicting requirements handled?

Fixed weekly offs, approved absences, eligibility, shift availability and non-overlap are hard exclusions. The solver maximizes required positions filled, so insufficient staff remain visible as unmet demand. Preferred offs are soft and appear in a separate review list. When coverage is infeasible, required positions have equal priority. The manager decides which contract needs escalation.

### 6. What is automated and what stays human?

Generation, impact checks, invalid assignment removal, candidate filtering, repair previews and audits are automatic. Humans set qualifications, client calendars, headcounts and exceptions, approve leave, accept or override the plan, and finalize. Software cannot determine whether a person has been trained. The day repair minimizes churn and may reassign people to reach maximum coverage. It shows those changes before applying them.

### 7. What changes at twice the size?

First I would measure solver latency and grid rendering separately on an 80-person dataset. I would index eligible people by process and pod, cache unchanged days, move expensive solves to a web worker and render only visible rows. Shared operations would require a server database, versioned writes and an audit log. I'd move to a horizon-wide constraint solver if working-hour limits or consecutive-day rules begin coupling different dates.

### 8. What would one more week buy?

I would prioritize a versioned roster with authenticated manager and pod-lead approvals. Two planners should be able to edit different pods and see a conflict if they change the same shift. I would test concurrent saves, restore an earlier published version, and show each person the changes since publication.

## Data and assumptions

- `sample.js` provides the initial data. `engine.js` contains pure scheduling and validation functions. `app.js` owns the views, edits, local persistence and CSV downloads.
- One business timezone, two non-overlapping four-hour shifts, AM 09:00–13:00 and PM 14:00–18:00. A person may work both. All absences are whole days. Weekly offs recur on configured weekdays. There is no automatic rotating rest quota, overtime or statutory compliance model.
- A dated minimum including zero wins over everything else. Otherwise the operating calendar decides whether the process is open. On an open day the weekday minimum overrides the default. Public holidays close only the applicable processes. `H` marks an idle holiday. `A` or `P` marks one duty, a check marks both and a dot means idle and available.
- Counts are positions, so two shifts for one employee count twice. The planner fills to the minimum. It does not plan discretionary overstaffing. Coverage rows follow the brand's pod. Employee rows follow the employee's pod. Filters affect displayed rows. Summary numbers, generation and exports always cover the company.
- A browser-local data store keeps the dataset and generated months across reloads on the same origin. Each reviewer gets an isolated sandbox. Data is not shared across devices. Clearing browser data loses edits. This is a single-manager prototype with no access controls. Use fictional data only. A setup change conservatively revalidates and reopens all generated months.
- I used ChatGPT/Codex for implementation, test design and documentation. Scheduling runs deterministically without an AI service. The walkthrough uses narrated screens from the sample workflow and a synthetic English voice.

## Credits

Inter is bundled under the [SIL Open Font License](licenses/Inter.txt). The SVG icon subset comes from [Lucide](licenses/Lucide.txt).

