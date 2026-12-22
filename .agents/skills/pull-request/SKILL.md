---
name: pull-request
description: Judge whether a change should exist, then write a pull request description the maintainer can skim and decide on. Use when opening a pull request, writing or rewriting its description, or refreshing it after new code, review or dependency changes.
metadata:
  internal: true
---

# Write a pull request the maintainer can decide on

Easy to skim comes first. After reading, the maintainer knows every significant user-facing change, every trade-off or shortcut and why it was accepted, and how agents reviewed it.

## Step 1: ask whether it should exist

Before the code review, start one fresh Opus agent (the newest Opus) with a single job: is this change needed at all? Code reviewers tend to improve what is there and rarely say to drop it. Skip this only for wording, docs or generated files.

Tell it to assume the code works, not to trust the description, and to answer with evidence:

- Who hits this, how often, and has anyone reported it? Open the original issue or the contributor's pull request first, if there is one. A contributor's report counts, even if they found it by testing.
- What happens to them without it, and can they recover?
- What does it cost to keep: production lines, new concepts, settings to support, new ways to fail?
- Would a much smaller change give most of the benefit?
- What is the best argument against its own answer?

It recommends **merge**, **make smaller** or **close**. Check the evidence it relies on most. For close or make smaller, put a note above everything else in the description and leave the pull request open for the maintainer to decide:

> **Recommendation from a separate Opus review: make this smaller.** Why, in two or three plain sentences. The smaller option. The best reason to keep it as it is.

## Step 2: answer these for yourself

Answer from the diff, the callers and the original request. An old description may be wrong or miss something.

1. What is this, for someone who has never heard of it?
2. When does it come up in real life, and has it happened yet? If it is rare, say so, and why it is still worth merging.
3. What can people or agents do now that they couldn't before?
4. What changes for people who do nothing? Go through commands, screens, settings, errors, waiting times, and what gets deleted or kept.
5. What does the person see at each step, such as while it waits, fails or stops? Quote the message.
6. What does it refuse, limit or lose? What stays changed if someone reverts it, such as deleted data, a migration or access?
7. Where did we accept something a careful person would question? Why, who pays for it, and what was the alternative? Was it forced on us, chosen by the maintainer, picked by the author, or left for later? Never present the author's pick as a risk the maintainer accepted.
8. What is known to be wrong, or was never tried for real?
9. Which agents reviewed it, how many times, and did they see the latest commit? Is anything still open?
10. What has to happen before merging, and what happens after? Look for open pull requests that conflict with this one or do the same job. If it builds on another one, what does it deliver alone?
11. Does it change a screen? List every state it adds or changes. If the flow itself changed, list every state in the flow.

## Step 3: write it for someone skimming

- Start with one bold sentence that says what people get. Fix the title too if it promises more than the change does.
- Include every significant change, and every trade-off with its reason. To shorten, cut words, never one of these.
- Aim for 150 to 300 words above the appendix. Keep the limits that would surprise the maintainer and move small ones to Details.
- Leave out file names, internal terms, test counts and fix history. Explain a term or replace it.
- One idea per bullet, key words in bold. Say what happens to a person, not what the code does.
- Pick the layout that suits the change. A small one may need three sentences and no headings.
- **Review** takes one or two lines, such as "Codex reviewed it 3 times, Opus once, both on the latest version. Nothing open." Count reviews you can find on the pull request or in the review threads. If only the author says it was reviewed, say so. Add open security scanner findings.
- **Merge** starts with ready, ready after #12, or not yet, then what it needs and what merging sets off. If the maintainer has a choice to make, put it first with your recommendation.
- Something that was never tried for real is a trade-off to state. It doesn't block the merge by itself.
- Credits, source links, checklists and command output go in a collapsed Details block.
- An update rewrites the text. It doesn't add to it.

Order: the close or make-smaller note if there is one, the description ending with Review and Merge, the UI appendix, Details, then the agent-review line.

Before saving, check: could the maintainer explain this to someone else, and would anything surprise them after merging?

### Example

> **Deleting an app while someone else is deploying it no longer breaks the app.**
>
> **When this happens:** rarely. Two agents work on the same app at once. A contributor reproduced it, and we know of no case in real use. It's worth fixing because it can delete a live app's data.
>
> **What changes**
> - **They take turns.** Before, the delete removed the app in the middle of the deploy. Now the second one waits and says why: "Waiting for a deploy of todo to finish (sam@example.com on Sams-MacBook, started 1m ago)".
> - **It gives up after 5 minutes,** says who is still running, and changes nothing. You can also press Ctrl+C.
>
> **Trade-offs**
> - **Five minutes can be too short,** because some deploys take longer. You run the command again.
> - **It doesn't ask again after waiting.** A delete you already confirmed removes the version that was just deployed.
>
> **Review:** Codex reviewed it twice, Opus once, both on the latest version. Nothing open.
>
> **Merge:** ready.

## UI states

A pull request that changes a screen gets an "Appendix: UI states" with a screenshot of every state from question 11, on the reviewed commit with made-up data. Consider empty, loading, filled, partial, denied, invalid, error, retry and success, plus mobile where the layout differs. Say what each state is and how a person gets there. List any you couldn't capture. If the main branch has since changed those screens, say the screenshots need retaking.

- **Up to 7 screenshots of a small change:** put them in the pull request. Push the images to a side branch named `ui-screenshots-<topic>` and embed `https://github.com/<owner>/<repo>/blob/<commit>/<file>?raw=true`.
- **More than 7, or a significant user flow:** make a private Claude artifact that walks through the flow in order, and link it. Only the account that made it can open it until it is shared. If that isn't the maintainer's account, or you can't publish one, save one HTML file with the screenshots embedded in it and hand that over.

Never put customer data, tokens or private links in them.

## Before you write "ready"

- The maintainer's yes is the only thing left: checks pass, the reviews still count for the latest commit under this repository's review rule, there are no conflicts, and no open finding blocks it.
- **A stacked pull request isn't ready while its base is another branch.** Merging it lands in that branch, not in the main one. Write "ready after #12", and move its base to the main branch once #12 is in.
- Check again after a push, a review or a dependency change.
- End the description with the invisible line `<!-- agent-review: pending -->`. Replace `pending` with the full head commit only when Codex and Opus both recommend merging, checks pass and nothing blocks it. A yes this repository's review rule carries over to a newer commit counts. An automation reads this line. Set it back to `pending` after a new commit or objection until that is true again.
- Re-read the current description and head commit before saving over them. Keep credits, issue links and other automation markers.
- Writing a description never gives permission to merge, release or deploy.

## In this repository

- `merge-ready` covers the code review and the checks. This skill covers whether the change should exist, and the description.
- Capture screens the way `review-ui-states` says.
- For issues, use `simple-issue-description`. Pull requests use this skill.
- Say in the Merge line when a merge publishes openseo.so. That needs the maintainer's explicit yes.
