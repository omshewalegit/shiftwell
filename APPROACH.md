# Shiftwell | Approach note

Om Madhukar Shewale · AI + Tech Intern assessment

[Live application](https://shiftwell-ops-planner.pointyhaven16.chatgpt.site) · [Source](https://github.com/omshewalegit/shiftwell)

## The decision behind the model

A client buys coverage for a process at a particular time. A person can cover two brands in different shifts, but counting that person twice in one shift would hide a shortage. I modelled demand at the level of brand, process, date and shift, with an integer minimum. A separate employee calendar determines supply.

## How the planner works

The browser loads a fictional team into a local data store. A JavaScript scheduling engine builds a minimum-cost maximum-flow network for each shift. Eligible people have unit capacity. Client duties accept up to the required headcount. A reverse edge lets the solver move a flexible employee when a specialist can only fill one role. This avoids a common failure of first-available assignment.

The solver maximizes coverage. Among equally complete plans, repairs prioritize keeping current assignments, then direct ownership, preferred days off and lower workload. An independent validator rejects invalid duties, counts distinct eligible staff and blocks finalization for any shortage. The manager controls qualifications, leave approval and acceptance of changes.

## A change that exposes the trade-off

On 7 January, approving Aanya Shah's leave removes two Bloom & Co duties. Repair adds two qualified substitutes and leaves other dates untouched. On 19 January, Drift Shoes has no free trained backup. The planner keeps the gap visible until a manager confirms another qualification or changes staffing. In the demo, Yash Verma can cover the morning once his training is recorded.

## Scope and evidence

The sample covers 40 employees, 25 brands and four pods. Fourteen engine tests include 100 small scheduling cases compared with exhaustive search. The demo uses two daily shifts, whole-day leave and local browser storage. Multi-user operation would need authenticated access, shared storage and versioned approvals. Longer-horizon work limits would require a model that links days.
