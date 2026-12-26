### Changed

- **Named approvers and viewers with an old sign-in need a new one** (Refs #365). From this version a sign-in counts only if your owner's key signed it. Before, somebody who could write to the company file, but didn't have your key, could add a sign-in there and approve with it where no approval rule covers the document.
  - **Who needs a new one:** everybody whose sign-in was made with a version before v0.4.55, or before you last replaced your owner's key. Under Settings, Sign-ins you see when each was made. If you aren't sure, make a new one. You, the owner, aren't affected: your key works as before, and you can still approve everything.
  - **Before the update,** post what these people have approved: what isn't posted by then has to be approved again.
  - **You have v0.4.55 or later now? Then make the new sign-ins before the update too,** so that nobody is locked out: under Sign-ins, revoke each old one, make a new one with the same name and hand it over. **With an older version, make them after the update:** one made there wouldn't count either.
  - **After the update,** an old sign-in lets nobody in, and what was approved with it and isn't posted yet doesn't post. Home says whose. Under Sign-ins, press "Make a new one" for each person you know, and revoke the others. Then your agent asks for those approvals again. If an approval rule names the person, choose the new sign-in there.
  - **You use passkeys?** Then a new sign-in needs yours, and an approver's own passkey has to be added again for the new sign-in.
  - **If you replace your owner's key,** everybody else needs a new sign-in. Sign-ins says how many people that is. The same holds where a copy of a company, or a copy that you make your books, gets new keys (Settings, "This company file").
  - **What stays open:** cashiers' sign-ins aren't signed yet (#398), and posted entries can still be changed in the file (#361). Run Pacioli so that other programs can't write to its folder.
