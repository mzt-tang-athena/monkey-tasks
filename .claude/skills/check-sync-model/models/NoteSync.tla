---- MODULE NoteSync ----
EXTENDS Naturals, FiniteSets

CONSTANTS
  AppLines,
  ObsidianLines,
  DesktopLines,
  MaxKills,
  AtomicWriters,
  Variant

Base == "base"

Lines == {Base} \cup AppLines \cup ObsidianLines \cup DesktopLines

Root == [id |-> 1, par |-> {}, lines |-> {Base}]

VARIABLES
  file,
  vers,
  nextId,
  lw,
  ls,
  app,
  acked,
  typed,
  kills,
  plan,
  kept

vars == <<file, vers, nextId, lw, ls, app, acked, typed, kills, plan, kept>>

Ids == {v.id : v \in vers}

Content(i) == (CHOOSE v \in vers : v.id = i).lines

Par(i) == (CHOOSE v \in vers : v.id = i).par

RECURSIVE Anc(_)
Anc(i) == {i} \cup UNION {Anc(p) : p \in Par(i)}

Leaves == Ids \ UNION {Par(i) : i \in Ids}

Saved == UNION {Content(i) : i \in Ids}

AppIdle == [ph |-> "idle", page |-> {}, line |-> "none"]

Init ==
  /\ file = {Base}
  /\ vers = {Root}
  /\ nextId = 2
  /\ lw = 1
  /\ ls = [ph |-> "idle", to |-> 0]
  /\ app = AppIdle
  /\ acked = {Base}
  /\ typed = {}
  /\ kills = 0
  /\ plan = {}
  /\ kept = {}

AddVersion(parents, lines) ==
  /\ vers' = vers \cup {[id |-> nextId, par |-> parents, lines |-> lines]}
  /\ nextId' = nextId + 1

AppOpensThePage ==
  /\ app.ph = "idle"
  /\ plan = {}
  /\ app' = [ph |-> "open", page |-> file, line |-> "none"]
  /\ UNCHANGED <<file, vers, nextId, lw, ls, acked, typed, kills, plan, kept>>

YouLeaveThePage ==
  /\ app.ph = "open"
  /\ app.line = "none"
  /\ app' = AppIdle
  /\ UNCHANGED <<file, vers, nextId, lw, ls, acked, typed, kills, plan, kept>>

YouTypeALine(l) ==
  /\ app.ph = "open"
  /\ app.line = "none"
  /\ l \notin typed
  /\ app' = [app EXCEPT !.line = l]
  /\ typed' = typed \cup {l}
  /\ kept' = kept \cup {l}
  /\ UNCHANGED <<file, vers, nextId, lw, ls, acked, kills, plan>>

TheAppReadsAKeptLine(l) ==
  /\ app.ph \in {"idle", "open"}
  /\ app.line = "none"
  /\ plan = {}
  /\ l \in kept
  /\ app' = [ph |-> "open", page |-> file, line |-> l]
  /\ UNCHANGED <<file, vers, nextId, lw, ls, acked, typed, kills, plan, kept>>

TheNoteAlreadyHoldsTheLine ==
  /\ app.ph = "open"
  /\ app.line \in app.page
  /\ file = app.page
  /\ Variant # "blindRestore"
  /\ app' = [app EXCEPT !.ph = "landed"]
  /\ UNCHANGED <<file, vers, nextId, lw, ls, acked, typed, kills, plan, kept>>

TheKeptLineGoes ==
  /\ app.ph = "landed"
  /\ kept' = kept \ {app.line}
  /\ app' = AppIdle
  /\ UNCHANGED <<file, vers, nextId, lw, ls, acked, typed, kills, plan>>

TheLaneChecksTheNote ==
  /\ app.ph = "open"
  /\ app.line # "none"
  /\ app.line \notin app.page \/ file # app.page \/ Variant = "blindRestore"
  /\ IF file = app.page
       THEN IF "app" \in AtomicWriters
              THEN /\ file' = app.page \cup {app.line}
                   /\ acked' = acked \cup {app.line}
                   /\ app' = [app EXCEPT !.ph = "landed"]
                   /\ UNCHANGED plan
              ELSE /\ app' = [app EXCEPT !.ph = "checked"]
                   /\ plan' = app.page \cup {app.line}
                   /\ UNCHANGED <<file, acked>>
       ELSE /\ app' = [app EXCEPT !.page = file]
            /\ UNCHANGED <<file, acked, plan>>
  /\ UNCHANGED <<vers, nextId, lw, ls, typed, kills, kept>>

SafTruncatesTheNote ==
  /\ app.ph = "checked"
  /\ file' = {}
  /\ app' = [app EXCEPT !.ph = "truncated"]
  /\ UNCHANGED <<vers, nextId, lw, ls, acked, typed, kills, plan, kept>>

SafWritesTheBytes ==
  /\ app.ph = "truncated"
  /\ file' = plan
  /\ acked' = acked \cup plan
  /\ app' = IF app.line = "none" THEN AppIdle ELSE [app EXCEPT !.ph = "landed"]
  /\ plan' = {}
  /\ UNCHANGED <<vers, nextId, lw, ls, typed, kills, kept>>

TheAppIsKilled ==
  /\ app.ph # "idle"
  /\ kills < MaxKills
  /\ kills' = kills + 1
  /\ app' = AppIdle
  /\ kept' = IF Variant = "lineInMemory" THEN {} ELSE kept
  /\ UNCHANGED <<file, vers, nextId, lw, ls, acked, typed, plan>>

TheAppHealsAtStart ==
  /\ app.ph = "idle"
  /\ plan # {}
  /\ IF file \subseteq plan /\ file # plan
       THEN /\ app' = [ph |-> "healing", page |-> file, line |-> "none"]
            /\ UNCHANGED plan
       ELSE /\ plan' = {}
            /\ UNCHANGED app
  /\ UNCHANGED <<file, vers, nextId, lw, ls, acked, typed, kills, kept>>

TheHealChecksTheNote ==
  /\ app.ph = "healing"
  /\ app' = IF file = app.page \/ Variant = "blindHeal"
              THEN [app EXCEPT !.ph = "checked"]
              ELSE AppIdle
  /\ UNCHANGED <<file, vers, nextId, lw, ls, acked, typed, kills, plan, kept>>

YouEditInObsidian(l) ==
  /\ l \notin typed
  /\ file' = file \cup {l}
  /\ acked' = acked \cup {l}
  /\ typed' = typed \cup {l}
  /\ UNCHANGED <<vers, nextId, lw, ls, app, kills, plan, kept>>

YouEditOnTheDesktop(l) ==
  /\ l \notin typed
  /\ \E v \in Leaves : AddVersion({v}, Content(v) \cup {l})
  /\ acked' = acked \cup {l}
  /\ typed' = typed \cup {l}
  /\ UNCHANGED <<file, lw, ls, app, kills, plan, kept>>

LiveSyncSavesTheFile ==
  /\ ls.ph = "idle"
  /\ file # Content(lw)
  /\ AddVersion({lw}, file)
  /\ lw' = nextId
  /\ UNCHANGED <<file, ls, app, acked, typed, kills, plan, kept>>

LiveSyncChecksAnIncomingVersion ==
  /\ ls.ph = "idle"
  /\ Leaves = {CHOOSE h \in Leaves : TRUE}
  /\ LET h == CHOOSE x \in Leaves : TRUE
     IN /\ h # lw
        /\ IF file = Content(lw)
             THEN IF "livesync" \in AtomicWriters
                    THEN /\ file' = Content(h)
                         /\ lw' = h
                         /\ UNCHANGED <<vers, nextId, ls>>
                    ELSE /\ ls' = [ph |-> "replay", to |-> h]
                         /\ UNCHANGED <<file, vers, nextId, lw>>
             ELSE /\ AddVersion({lw}, file)
                  /\ lw' = nextId
                  /\ UNCHANGED <<file, ls>>
  /\ UNCHANGED <<app, acked, typed, kills, plan, kept>>

LiveSyncWritesTheFile ==
  /\ ls.ph = "replay"
  /\ file' = Content(ls.to)
  /\ lw' = ls.to
  /\ ls' = [ph |-> "idle", to |-> 0]
  /\ UNCHANGED <<vers, nextId, app, acked, typed, kills, plan, kept>>

Common(a, b) ==
  LET both == Anc(a) \cap Anc(b)
  IN CHOOSE c \in both : \A d \in both : c >= d

Merge(a, b) ==
  LET base == Content(Common(a, b))
      left == Content(a)
      right == Content(b)
  IN (left \cup right) \ ((base \ left) \cup (base \ right))

LiveSyncMergesAConflict ==
  /\ \E a, b \in Leaves :
       /\ a < b
       /\ AddVersion({a, b}, Merge(a, b))
  /\ UNCHANGED <<file, lw, ls, app, acked, typed, kills, plan, kept>>

EverythingIsSynced ==
  /\ ls.ph = "idle"
  /\ app.ph = "idle"
  /\ plan = {}
  /\ kept = {}
  /\ Leaves = {lw}
  /\ file = Content(lw)
  /\ UNCHANGED vars

Next ==
  \/ AppOpensThePage
  \/ YouLeaveThePage
  \/ \E l \in AppLines : YouTypeALine(l)
  \/ \E l \in AppLines : TheAppReadsAKeptLine(l)
  \/ TheNoteAlreadyHoldsTheLine
  \/ TheKeptLineGoes
  \/ TheLaneChecksTheNote
  \/ SafTruncatesTheNote
  \/ SafWritesTheBytes
  \/ TheAppIsKilled
  \/ TheAppHealsAtStart
  \/ TheHealChecksTheNote
  \/ \E l \in ObsidianLines : YouEditInObsidian(l)
  \/ \E l \in DesktopLines : YouEditOnTheDesktop(l)
  \/ LiveSyncSavesTheFile
  \/ LiveSyncChecksAnIncomingVersion
  \/ LiveSyncWritesTheFile
  \/ LiveSyncMergesAConflict
  \/ EverythingIsSynced

Fairness ==
  /\ WF_vars(\E l \in AppLines : TheAppReadsAKeptLine(l))
  /\ WF_vars(TheNoteAlreadyHoldsTheLine)
  /\ WF_vars(TheKeptLineGoes)
  /\ WF_vars(TheLaneChecksTheNote)
  /\ WF_vars(SafTruncatesTheNote)
  /\ WF_vars(SafWritesTheBytes)
  /\ WF_vars(TheAppHealsAtStart)
  /\ WF_vars(TheHealChecksTheNote)
  /\ WF_vars(LiveSyncSavesTheFile)
  /\ WF_vars(LiveSyncChecksAnIncomingVersion)
  /\ WF_vars(LiveSyncWritesTheFile)
  /\ WF_vars(LiveSyncMergesAConflict)

Spec == Init /\ [][Next]_vars /\ Fairness

OthersWaitForTheAppWrite ==
  /\ ~(app.ph \in {"checked", "truncated"} /\ app' = app /\ acked' # acked)
  /\ ~(plan # {} /\ vers' # vers)
  /\ ~(file = {} /\ app' = app /\ acked' # acked)

HealRaceSpec ==
  Init /\ [][Next /\ OthersWaitForTheAppWrite]_vars /\ Fairness

NoAcknowledgedLineLost ==
  \A l \in acked : l \in file \/ \E i \in Leaves : l \in Content(i)

NoSavedLineLeavesTheHead ==
  \A l \in Saved : \E i \in Leaves : l \in Content(i)

NoLineWrittenTwice ==
  app.ph = "checked" => app.line \notin app.page

FileAndDatabaseAgree ==
  <>[](Leaves = {lw} /\ file = Content(lw) /\ acked \subseteq file)

EveryTypedLineLands ==
  <>[](typed \subseteq file /\ kept = {})

====
