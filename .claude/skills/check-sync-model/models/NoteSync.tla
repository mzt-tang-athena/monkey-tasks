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
  plan

vars == <<file, vers, nextId, lw, ls, app, acked, typed, kills, plan>>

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

AddVersion(parents, lines) ==
  /\ vers' = vers \cup {[id |-> nextId, par |-> parents, lines |-> lines]}
  /\ nextId' = nextId + 1

AppOpensThePage ==
  /\ app.ph = "idle"
  /\ plan = {}
  /\ app' = [ph |-> "open", page |-> file, line |-> "none"]
  /\ UNCHANGED <<file, vers, nextId, lw, ls, acked, typed, kills, plan>>

YouLeaveThePage ==
  /\ app.ph = "open"
  /\ app.line = "none"
  /\ app' = AppIdle
  /\ UNCHANGED <<file, vers, nextId, lw, ls, acked, typed, kills, plan>>

YouTypeALine(l) ==
  /\ app.ph = "open"
  /\ app.line = "none"
  /\ l \notin typed
  /\ app' = [app EXCEPT !.line = l]
  /\ typed' = typed \cup {l}
  /\ UNCHANGED <<file, vers, nextId, lw, ls, acked, kills, plan>>

TheLaneChecksTheNote ==
  /\ app.ph = "open"
  /\ app.line # "none"
  /\ IF file = app.page
       THEN IF "app" \in AtomicWriters
              THEN /\ file' = app.page \cup {app.line}
                   /\ acked' = acked \cup {app.line}
                   /\ app' = AppIdle
                   /\ UNCHANGED plan
              ELSE /\ app' = [app EXCEPT !.ph = "checked"]
                   /\ plan' = app.page \cup {app.line}
                   /\ UNCHANGED <<file, acked>>
       ELSE /\ app' = [app EXCEPT !.page = file]
            /\ UNCHANGED <<file, acked, plan>>
  /\ UNCHANGED <<vers, nextId, lw, ls, typed, kills>>

SafTruncatesTheNote ==
  /\ app.ph = "checked"
  /\ file' = {}
  /\ app' = [app EXCEPT !.ph = "truncated"]
  /\ UNCHANGED <<vers, nextId, lw, ls, acked, typed, kills, plan>>

SafWritesTheBytes ==
  /\ app.ph = "truncated"
  /\ file' = plan
  /\ acked' = acked \cup plan
  /\ app' = AppIdle
  /\ plan' = {}
  /\ UNCHANGED <<vers, nextId, lw, ls, typed, kills>>

TheAppIsKilled ==
  /\ app.ph # "idle"
  /\ kills < MaxKills
  /\ kills' = kills + 1
  /\ app' = AppIdle
  /\ UNCHANGED <<file, vers, nextId, lw, ls, acked, typed, plan>>

TheAppHealsAtStart ==
  /\ app.ph = "idle"
  /\ plan # {}
  /\ IF file \subseteq plan /\ file # plan
       THEN /\ app' = [ph |-> "healing", page |-> file, line |-> "none"]
            /\ UNCHANGED plan
       ELSE /\ plan' = {}
            /\ UNCHANGED app
  /\ UNCHANGED <<file, vers, nextId, lw, ls, acked, typed, kills>>

TheHealChecksTheNote ==
  /\ app.ph = "healing"
  /\ app' = IF file = app.page \/ Variant = "blindHeal"
              THEN [app EXCEPT !.ph = "checked"]
              ELSE AppIdle
  /\ UNCHANGED <<file, vers, nextId, lw, ls, acked, typed, kills, plan>>

YouEditInObsidian(l) ==
  /\ l \notin typed
  /\ file' = file \cup {l}
  /\ acked' = acked \cup {l}
  /\ typed' = typed \cup {l}
  /\ UNCHANGED <<vers, nextId, lw, ls, app, kills, plan>>

YouEditOnTheDesktop(l) ==
  /\ l \notin typed
  /\ \E v \in Leaves : AddVersion({v}, Content(v) \cup {l})
  /\ acked' = acked \cup {l}
  /\ typed' = typed \cup {l}
  /\ UNCHANGED <<file, lw, ls, app, kills, plan>>

LiveSyncSavesTheFile ==
  /\ ls.ph = "idle"
  /\ file # Content(lw)
  /\ AddVersion({lw}, file)
  /\ lw' = nextId
  /\ UNCHANGED <<file, ls, app, acked, typed, kills, plan>>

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
  /\ UNCHANGED <<app, acked, typed, kills, plan>>

LiveSyncWritesTheFile ==
  /\ ls.ph = "replay"
  /\ file' = Content(ls.to)
  /\ lw' = ls.to
  /\ ls' = [ph |-> "idle", to |-> 0]
  /\ UNCHANGED <<vers, nextId, app, acked, typed, kills, plan>>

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
  /\ UNCHANGED <<file, lw, ls, app, acked, typed, kills, plan>>

EverythingIsSynced ==
  /\ ls.ph = "idle"
  /\ app.ph = "idle"
  /\ plan = {}
  /\ Leaves = {lw}
  /\ file = Content(lw)
  /\ UNCHANGED vars

Next ==
  \/ AppOpensThePage
  \/ YouLeaveThePage
  \/ \E l \in AppLines : YouTypeALine(l)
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

FileAndDatabaseAgree ==
  <>[](Leaves = {lw} /\ file = Content(lw) /\ acked \subseteq file)

====
