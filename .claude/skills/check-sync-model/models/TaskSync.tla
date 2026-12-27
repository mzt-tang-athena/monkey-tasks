---- MODULE TaskSync ----
EXTENDS Naturals, FiniteSets, Sequences

CONSTANTS
  Cells,
  OldClient,
  NewClient,
  MaxWrites,
  MaxFaults,
  MaxCompact,
  MaxAhead,
  MaxNewer,
  MaxBackup,
  MaxServerBackup,
  MaxRule,
  Variant

NodeOrder == <<"desk", "phone">>

Nodes == {NodeOrder[i] : i \in 1..Len(NodeOrder)}

Rank(n) == CHOOSE i \in 1..Len(NodeOrder) : NodeOrder[i] = n

None == [st |-> 0, nd |-> "none", gen |-> 0, c |-> "none", bad |-> "none"]

Later(a, b) ==
  \/ a.st > b.st
  \/ /\ a.st = b.st
     /\ a.st > 0
     /\ Rank(a.nd) > Rank(b.nd)

AtLeast(a, b) == a = b \/ Later(a, b)

MaxIn(S) == CHOOSE x \in S : \A y \in S : AtLeast(x, y)

Newest(c, S) ==
  LET T == {x \in S : x.c = c}
  IN IF T = {} THEN None ELSE MaxIn(T)

Max(a, b) == IF a > b THEN a ELSE b

Clashes(shown, ch) ==
  /\ shown # None
  /\ shown.nd # ch.nd
  /\ (shown.bad = "rule") # (ch.bad = "rule")

Allowed(shown, S) == {ch \in S : ~(Later(ch, shown) /\ Clashes(shown, ch))}

Shows(shown, S) == IF S = {} THEN shown ELSE MaxIn(S \cup {shown})

Lands(shown, S) == Allowed(Shows(shown, Allowed(shown, S)), S)

OldServer == Variant \in {"oldServer", "refusalSkipsThePull"}

Idle == [ph |-> "idle", batch |-> {}]

NoBackup == [rep |-> "none"]

NothingParked == [push |-> {}, pull |-> {}, gone |-> {}]

VARIABLES
  rep,
  unpushed,
  pushed,
  hlc,
  ahead,
  cursor,
  run,
  srv,
  feed,
  seqHigh,
  net,
  made,
  collateral,
  dropped,
  writes,
  faults,
  spent,
  backup,
  srvBackup,
  gen,
  acked,
  parked

held == <<acked, parked>>

vars == <<rep, unpushed, pushed, hlc, ahead, cursor, run, srv, feed, seqHigh,
          net, made, collateral, dropped, writes, faults, spent, backup,
          srvBackup, gen, acked, parked>>

Msg(k, n, batch, since, chs, seq) ==
  [k |-> k, nd |-> n, gen |-> 0, cur |-> TRUE, batch |-> batch, since |-> since,
   chs |-> chs, seq |-> seq]

PullMsg(n) == [Msg("pull", n, {}, cursor[n], {}, 0) EXCEPT !.gen = gen[n]]

Responses == {"pushOk", "pushNo", "pullOk"}

Stale(n, msgs) ==
  {IF m.nd = n THEN [m EXCEPT !.cur = FALSE] ELSE m :
     m \in {x \in msgs : ~(x.nd = n /\ x.k \in Responses)}}

MaxSeq == IF feed = {} THEN 0 ELSE (CHOOSE e \in feed : \A f \in feed : e.seq >= f.seq).seq

Own(ch, n, g) == ch.nd = n /\ ch.gen = g

Waiting(n) == {e.ch : e \in {f \in feed : f.seq > cursor[n] /\ ~Own(f.ch, n, gen[n])}}

Init ==
  /\ rep = [n \in Nodes |-> [c \in Cells |-> None]]
  /\ unpushed = [n \in Nodes |-> {}]
  /\ pushed = [n \in Nodes |-> {}]
  /\ hlc = [n \in Nodes |-> 0]
  /\ ahead = [n \in Nodes |-> FALSE]
  /\ cursor = [n \in Nodes |-> 0]
  /\ run = [n \in Nodes |-> Idle]
  /\ srv = [c \in Cells |-> None]
  /\ feed = {}
  /\ seqHigh = 0
  /\ net = {}
  /\ made = {}
  /\ collateral = [push |-> {}, pull |-> {}, read |-> {}]
  /\ dropped = {}
  /\ writes = 0
  /\ faults = 0
  /\ spent = [k \in {"compact", "ahead", "newer", "backup", "restore",
                     "sbackup", "srestore", "rule", "retry"} |-> 0]
  /\ backup = [n \in Nodes |-> NoBackup]
  /\ srvBackup = NoBackup
  /\ gen = [n \in Nodes |-> 0]
  /\ acked = [n \in Nodes |-> [c \in Cells |-> None]]
  /\ parked = [n \in Nodes |-> NothingParked]

Spend(k) == spent' = [spent EXCEPT ![k] = @ + 1]

Reopens(n) ==
  gen' = IF Variant = "nodeKeptOnOpen" THEN gen ELSE [gen EXCEPT ![n] = @ + 1]

LandsLater(n, c, shown) ==
  IF Variant = "dropClearsTheCell" THEN {}
  ELSE Lands(shown, {ch \in parked[n].gone : ch.c = c})

LocalWrite(n, c, bad) ==
  LET ch == [st |-> hlc[n] + 1, nd |-> n, gen |-> gen[n], c |-> c, bad |-> bad]
      shown == Shows(rep[n][c], {ch})
      late == LandsLater(n, c, shown)
  IN /\ writes < MaxWrites
     /\ writes' = writes + 1
     /\ rep' = [rep EXCEPT ![n][c] = Shows(shown, late)]
     /\ acked' = [acked EXCEPT ![n][c] = Newest(c, late \cup {@})]
     /\ parked' = [parked EXCEPT ![n].gone = @ \ late]
     /\ dropped' = IF Later(ch, rep[n][c]) THEN dropped ELSE dropped \cup {ch}
     /\ unpushed' = [unpushed EXCEPT ![n] = @ \cup {ch}]
     /\ hlc' = [hlc EXCEPT ![n] = @ + 1]
     /\ made' = made \cup {ch}
     /\ UNCHANGED <<pushed, ahead, cursor, run, srv, feed, seqHigh, net,
                    collateral, faults, backup, srvBackup, gen>>

YouEditATask(n, c) ==
  /\ LocalWrite(n, c, IF ahead[n] THEN "ahead" ELSE "none")
  /\ UNCHANGED spent

NewerAppWritesANewField(n, c) ==
  /\ n = NewClient
  /\ spent["newer"] < MaxNewer
  /\ Spend("newer")
  /\ LocalWrite(n, c, "newer")

YouBreakARuleTheServerKeeps(n, c) ==
  /\ spent["rule"] < MaxRule
  /\ Spend("rule")
  /\ LocalWrite(n, c, "rule")

AClockJumpsAhead(n) ==
  /\ spent["ahead"] < MaxAhead
  /\ ~ahead[n]
  /\ Spend("ahead")
  /\ ahead' = [ahead EXCEPT ![n] = TRUE]
  /\ UNCHANGED <<rep, unpushed, pushed, hlc, cursor, run, srv, feed, seqHigh,
                 net, made, collateral, dropped, writes, faults, backup,
                 srvBackup, gen, held>>

SyncStarts(n) ==
  /\ run[n].ph = "idle"
  /\ IF unpushed[n] # {}
       THEN /\ run' = [run EXCEPT ![n] = [ph |-> "push", batch |-> unpushed[n]]]
            /\ net' = net \cup {Msg("push", n, unpushed[n], 0, {}, 0)}
            /\ IF Variant = "markOnSend"
                 THEN /\ pushed' = [pushed EXCEPT ![n] = @ \cup unpushed[n]]
                      /\ unpushed' = [unpushed EXCEPT ![n] = {}]
                 ELSE UNCHANGED <<pushed, unpushed>>
       ELSE /\ run' = [run EXCEPT ![n] = [ph |-> "pull", batch |-> {}]]
            /\ net' = net \cup {PullMsg(n)}
            /\ UNCHANGED <<pushed, unpushed>>
  /\ UNCHANGED <<rep, hlc, ahead, cursor, srv, feed, seqHigh, made,
                 collateral, dropped, writes, faults, spent, backup, srvBackup,
                 gen, held>>

Reply(m, r) == IF m.cur THEN {r} ELSE {}

Taken(m, keep, r) ==
  /\ keep => faults < MaxFaults
  /\ faults' = IF keep THEN faults + 1 ELSE faults
  /\ net' = (IF keep THEN net ELSE net \ {m}) \cup Reply(m, r)

ServerTakesAPush(m, keep) ==
  /\ m.k = "push"
  /\ LET batch == m.batch
         refused == {ch \in batch :
                       \/ ch.bad = "ahead"
                       \/ /\ ch.bad = "rule"
                          /\ \/ Variant # "staleRuleIsStored"
                             \/ Later(ch, srv[ch.c])}
         stored == {e.ch : e \in feed}
         good == batch \ refused
         new == IF Variant = "noDedupe" THEN good ELSE good \ stored
     IN IF refused # {} /\ OldServer
          THEN /\ Taken(m, keep, Msg("pushNo", m.nd, {}, 0, {}, 0))
               /\ collateral' = [collateral EXCEPT !.push = @ \cup good]
               /\ UNCHANGED <<srv, feed, seqHigh>>
          ELSE /\ Taken(m, keep, Msg("pushOk", m.nd, good, 0, refused, 0))
               /\ feed' = IF new = {} THEN feed
                          ELSE feed \cup {[seq |-> seqHigh + 1, ch |-> ch] : ch \in new}
               /\ seqHigh' = IF new = {} THEN seqHigh ELSE seqHigh + 1
               /\ srv' = [c \in Cells |-> IF Later(Newest(c, good), srv[c])
                                           THEN Newest(c, good) ELSE srv[c]]
               /\ UNCHANGED collateral
  /\ UNCHANGED <<rep, unpushed, pushed, hlc, ahead, cursor, run, made,
                 dropped, writes, spent, backup, srvBackup, gen, held>>

ServerAnswersAPull(m, keep) ==
  /\ m.k = "pull"
  /\ Taken(m, keep, Msg("pullOk", m.nd, {}, 0,
                        {e \in feed : e.seq > m.since /\ ~Own(e.ch, m.nd, m.gen)},
                        MaxSeq))
  /\ UNCHANGED <<rep, unpushed, pushed, hlc, ahead, cursor, run, srv, feed,
                 seqHigh, made, collateral, dropped, writes, spent, backup,
                 srvBackup, gen, held>>

AheadOf(U) == IF Variant = "noRestamp" THEN {} ELSE {ch \in U : ch.bad = "ahead"}

Restamp(n, U, ch) ==
  IF ch \in AheadOf(U)
    THEN [ch EXCEPT !.st = hlc[n] + Cardinality({d \in AheadOf(U) : d.st <= ch.st}),
                    !.bad = "none"]
    ELSE ch

HealedHlc(n, U) == hlc[n] + Cardinality(AheadOf(U))

HealedRep(n, U) == [c \in Cells |-> Restamp(n, U, rep[n][c])]

Heals(n, U) ==
  /\ ahead' = IF Variant = "noRestamp" THEN ahead ELSE [ahead EXCEPT ![n] = FALSE]
  /\ unpushed' = [unpushed EXCEPT ![n] = {Restamp(n, U, ch) : ch \in U}]
  /\ made' = (made \ AheadOf(U)) \cup {Restamp(n, U, ch) : ch \in AheadOf(U)}

PushAccepted(n, m) ==
  /\ m.k = "pushOk"
  /\ m.nd = n
  /\ m.cur
  /\ run[n].ph = "push"
  /\ IF Variant = "markOnSend"
       THEN /\ UNCHANGED <<pushed, unpushed, ahead, hlc, rep, made, held>>
       ELSE LET refused == {ch \in m.chs : ch.bad = "rule"}
                U == unpushed[n] \ (m.batch \cup refused)
            IN /\ pushed' = [pushed EXCEPT ![n] = @ \cup m.batch]
               /\ Heals(n, U)
               /\ hlc' = [hlc EXCEPT ![n] = HealedHlc(n, U)]
               /\ rep' = [rep EXCEPT ![n] = HealedRep(n, U)]
               /\ acked' = [acked EXCEPT ![n] = [c \in Cells |->
                              Newest(c, m.batch \cup {acked[n][c]})]]
               /\ parked' = [parked EXCEPT ![n].push = @ \cup refused]
  /\ run' = [run EXCEPT ![n] = [ph |-> "pull", batch |-> {}]]
  /\ net' = (net \ {m}) \cup {PullMsg(n)}
  /\ UNCHANGED <<cursor, srv, feed, seqHigh, collateral, dropped, writes,
                 faults, spent, backup, srvBackup, gen>>

PushRefused(n, m) ==
  /\ m.k = "pushNo"
  /\ m.nd = n
  /\ m.cur
  /\ run[n].ph = "push"
  /\ IF Variant = "refusalSkipsThePull"
       THEN /\ run' = [run EXCEPT ![n] = Idle]
            /\ net' = Stale(n, net \ {m})
            /\ collateral' = [collateral EXCEPT !.pull = @ \cup {ch \in Waiting(n) : ch.bad = "none"}]
       ELSE /\ run' = [run EXCEPT ![n] = [ph |-> "pull", batch |-> {}]]
            /\ net' = (net \ {m}) \cup {PullMsg(n)}
            /\ UNCHANGED collateral
  /\ UNCHANGED <<rep, unpushed, pushed, hlc, ahead, cursor, srv, feed, seqHigh,
                 made, dropped, writes, faults, spent, backup, srvBackup, gen,
                 held>>

PullArrives(n, m) ==
  /\ m.k = "pullOk"
  /\ m.nd = n
  /\ m.cur
  /\ run[n].ph = "pull"
  /\ \E base \in {HealedRep(n, unpushed[n])}, incoming \in {{e.ch : e \in m.chs}} :
     LET U == unpushed[n]
         unreadable == IF n = OldClient THEN {ch \in incoming : ch.bad = "newer"} ELSE {}
         usable == incoming \ unreadable
         Unguarded(c) ==
           LET T == {e \in m.chs : e.ch.c = c /\ e.ch \in usable}
           IN IF T = {} THEN base[c]
              ELSE (CHOOSE e \in T : \A f \in T :
                      e.seq > f.seq \/ (e.seq = f.seq /\ AtLeast(e.ch, f.ch))).ch
         Of(c, S) == {ch \in S : ch.c = c}
         top == IF incoming = {} THEN 0 ELSE MaxIn(incoming).st
     IN \E landed \in {[c \in Cells |-> Lands(base[c], Of(c, usable))]} :
        \E late \in {[c \in Cells |-> LandsLater(n, c, Shows(base[c], landed[c]))]} :
        IF unreadable # {} /\ Variant = "wholePull"
          THEN /\ collateral' = [collateral EXCEPT !.read = @ \cup {ch \in incoming : ch.bad = "none"}]
               /\ UNCHANGED <<rep, hlc, cursor, unpushed, ahead, made, held>>
          ELSE /\ Heals(n, U)
               /\ acked' = [acked EXCEPT ![n] = [c \in Cells |->
                              Newest(c, landed[c] \cup late[c] \cup {acked[n][c]})]]
               /\ parked' = [parked EXCEPT
                     ![n].pull = @ \cup ((usable \ UNION {landed[c] : c \in Cells})
                                           \ parked[n].gone),
                     ![n].gone = @ \ UNION {late[c] : c \in Cells}]
               /\ rep' = [rep EXCEPT ![n] = [c \in Cells |->
                            IF Variant = "noStampGuard" THEN Unguarded(c)
                            ELSE Shows(base[c], landed[c] \cup late[c])]]
               /\ hlc' = [hlc EXCEPT ![n] =
                            IF Variant = "noSeen" THEN HealedHlc(n, U)
                            ELSE Max(HealedHlc(n, U), top)]
               /\ cursor' = [cursor EXCEPT ![n] = m.seq]
               /\ UNCHANGED collateral
  /\ run' = [run EXCEPT ![n] = Idle]
  /\ net' = Stale(n, net \ {m})
  /\ UNCHANGED <<pushed, srv, feed, seqHigh, dropped, writes, faults, spent,
                 backup, srvBackup, gen>>

PhaseKinds == [push |-> {"push", "pushOk", "pushNo"}, pull |-> {"pull", "pullOk"}]

InFlight(n) ==
  /\ run[n].ph # "idle"
  /\ \E m \in net : m.nd = n /\ m.cur /\ m.k \in PhaseKinds[run[n].ph]

SyncEnds(n) ==
  /\ run' = [run EXCEPT ![n] = Idle]
  /\ net' = Stale(n, net)
  /\ UNCHANGED <<rep, unpushed, pushed, hlc, ahead, cursor, srv, feed, seqHigh,
                 made, collateral, dropped, writes, spent, backup, srvBackup,
                 held>>

TimesOutOnALostMessage(n) ==
  /\ run[n].ph # "idle"
  /\ ~InFlight(n)
  /\ SyncEnds(n)
  /\ UNCHANGED <<faults, gen>>

TimesOutOnASlowServer(n) ==
  /\ InFlight(n)
  /\ faults < MaxFaults
  /\ faults' = faults + 1
  /\ SyncEnds(n)
  /\ UNCHANGED gen

AppIsKilled(n) ==
  /\ faults < MaxFaults
  /\ faults' = faults + 1
  /\ SyncEnds(n)
  /\ Reopens(n)

NetworkLosesAMessage(m) ==
  /\ faults < MaxFaults
  /\ faults' = faults + 1
  /\ net' = net \ {m}
  /\ UNCHANGED <<rep, unpushed, pushed, hlc, ahead, cursor, run, srv, feed,
                 seqHigh, made, collateral, dropped, writes, spent, backup,
                 srvBackup, gen, held>>

ServerCompactsTheFeed ==
  /\ spent["compact"] < MaxCompact
  /\ Spend("compact")
  /\ feed' = IF Variant = "compactKeepsFirst"
               THEN {e \in feed : \A f \in feed : f.ch.c = e.ch.c => e.seq <= f.seq}
               ELSE {e \in feed : e.ch = Newest(e.ch.c, {f.ch : f \in feed})}
  /\ UNCHANGED <<rep, unpushed, pushed, hlc, ahead, cursor, run, srv, seqHigh,
                 net, made, collateral, dropped, writes, faults, backup,
                 srvBackup, gen, held>>

PhoneBacksUp(n) ==
  /\ n = OldClient
  /\ spent["backup"] < MaxBackup
  /\ Spend("backup")
  /\ backup' = [backup EXCEPT ![n] = [rep |-> rep[n], unpushed |-> unpushed[n],
                                      pushed |-> pushed[n], cursor |-> cursor[n],
                                      acked |-> acked[n], parked |-> parked[n]]]
  /\ UNCHANGED <<rep, unpushed, pushed, hlc, ahead, cursor, run, srv, feed,
                 seqHigh, net, made, collateral, dropped, writes, faults,
                 srvBackup, gen, held>>

PhoneRestoresTheBackup(n) ==
  /\ backup[n] # NoBackup
  /\ spent["restore"] < MaxBackup
  /\ Spend("restore")
  /\ rep' = [rep EXCEPT ![n] = backup[n].rep]
  /\ unpushed' = [unpushed EXCEPT ![n] = backup[n].unpushed]
  /\ pushed' = [pushed EXCEPT ![n] = backup[n].pushed]
  /\ cursor' = [cursor EXCEPT ![n] = backup[n].cursor]
  /\ acked' = [acked EXCEPT ![n] = backup[n].acked]
  /\ parked' = [parked EXCEPT ![n] = backup[n].parked]
  /\ run' = [run EXCEPT ![n] = Idle]
  /\ net' = Stale(n, net)
  /\ Reopens(n)
  /\ UNCHANGED <<hlc, ahead, srv, feed, seqHigh, made, collateral, dropped,
                 writes, faults, backup, srvBackup>>

ServerBacksUp ==
  /\ spent["sbackup"] < MaxServerBackup
  /\ Spend("sbackup")
  /\ srvBackup' = [rep |-> "server", srv |-> srv, feed |-> feed, seqHigh |-> seqHigh]
  /\ UNCHANGED <<rep, unpushed, pushed, hlc, ahead, cursor, run, srv, feed,
                 seqHigh, net, made, collateral, dropped, writes, faults,
                 backup, gen, held>>

ServerRestoresTheBackup ==
  /\ srvBackup # NoBackup
  /\ spent["srestore"] < MaxServerBackup
  /\ Spend("srestore")
  /\ srv' = srvBackup.srv
  /\ feed' = srvBackup.feed
  /\ seqHigh' = srvBackup.seqHigh
  /\ UNCHANGED <<rep, unpushed, pushed, hlc, ahead, cursor, run, net, made,
                 collateral, dropped, writes, faults, backup, srvBackup, gen,
                 held>>

NothingElseMoves(n) ==
  UNCHANGED <<pushed, hlc, ahead, run, srv, feed, seqHigh, net, made,
              collateral, dropped, writes, faults, backup, srvBackup, gen>>

Settles(n, c, shown, taken, still, queue) ==
  LET landed == Lands(shown, still.wake \cup {ch \in still.gone : ch.c = c})
  IN /\ rep' = [rep EXCEPT ![n][c] = Shows(shown, landed)]
     /\ acked' = [acked EXCEPT ![n][c] = Newest(c, taken \cup landed \cup {@})]
     /\ unpushed' = [unpushed EXCEPT ![n] = @ \cup queue]
     /\ parked' = [parked EXCEPT ![n] = [push |-> still.push,
                                         pull |-> still.pull \ landed,
                                         gone |-> still.gone \ landed]]

YouRetryAPush(n, ch) ==
  /\ ch \in parked[n].push
  /\ spent["retry"] < MaxRule
  /\ Spend("retry")
  /\ ch \in Allowed(rep[n][ch.c], {ch})
  /\ Settles(n, ch.c, Shows(rep[n][ch.c], {ch}), {},
             [push |-> parked[n].push \ {ch}, pull |-> parked[n].pull,
              gone |-> parked[n].gone, wake |-> {}], {ch})
  /\ NothingElseMoves(n)
  /\ UNCHANGED cursor

YouRetryAPull(n, ch) ==
  /\ ch \in parked[n].pull
  /\ spent["retry"] < MaxRule
  /\ Spend("retry")
  /\ ch \in Allowed(rep[n][ch.c], {ch})
  /\ Settles(n, ch.c, Shows(rep[n][ch.c], {ch}), {ch},
             [push |-> parked[n].push, pull |-> parked[n].pull \ {ch},
              gone |-> parked[n].gone, wake |-> {}], {})
  /\ NothingElseMoves(n)
  /\ UNCHANGED cursor

ClearsTheCell(n, ch) ==
  /\ rep' = IF rep[n][ch.c] = ch THEN [rep EXCEPT ![n][ch.c] = None] ELSE rep
  /\ cursor' = [cursor EXCEPT ![n] = 0]
  /\ parked' = [parked EXCEPT ![n].push = @ \ {ch}]
  /\ UNCHANGED <<acked, unpushed>>

YouDropAPush(n, ch) ==
  /\ ch \in parked[n].push
  /\ IF Variant = "dropClearsTheCell" THEN ClearsTheCell(n, ch)
     ELSE IF rep[n][ch.c] = ch
       THEN /\ Settles(n, ch.c, Newest(ch.c, unpushed[n] \cup {acked[n][ch.c]}), {},
                       [push |-> parked[n].push \ {ch}, pull |-> parked[n].pull,
                        gone |-> parked[n].gone,
                        wake |-> {p \in parked[n].pull : p.c = ch.c}], {})
            /\ UNCHANGED cursor
       ELSE /\ parked' = [parked EXCEPT ![n].push = @ \ {ch}]
            /\ UNCHANGED <<rep, acked, unpushed, cursor>>
  /\ NothingElseMoves(n)
  /\ UNCHANGED spent

YouDropAPull(n, ch) ==
  /\ ch \in parked[n].pull
  /\ IF Variant = "dropClearsTheCell"
       THEN /\ parked' = [parked EXCEPT ![n].pull = @ \ {ch}, ![n].gone = @ \cup {ch}]
            /\ UNCHANGED <<rep, acked, unpushed>>
       ELSE Settles(n, ch.c, rep[n][ch.c], {},
                    [push |-> parked[n].push, pull |-> parked[n].pull \ {ch},
                     gone |-> parked[n].gone \cup {ch}, wake |-> {}], {})
  /\ NothingElseMoves(n)
  /\ UNCHANGED <<cursor, spent>>

YouDrop(n) ==
  \/ \E ch \in parked[n].push : YouDropAPush(n, ch)
  \/ \E ch \in parked[n].pull : YouDropAPull(n, ch)

YouRetry(n) ==
  \/ \E ch \in parked[n].push : YouRetryAPush(n, ch)
  \/ \E ch \in parked[n].pull : YouRetryAPull(n, ch)

ClientReceives(n) ==
  \E m \in net : PushAccepted(n, m) \/ PushRefused(n, m) \/ PullArrives(n, m)

ServerServes(n) ==
  \E m \in net, keep \in BOOLEAN :
    /\ m.nd = n
    /\ ServerTakesAPush(m, keep) \/ ServerAnswersAPull(m, keep)

Next ==
  \/ \E n \in Nodes, c \in Cells : YouEditATask(n, c)
  \/ \E n \in Nodes, c \in Cells : NewerAppWritesANewField(n, c)
  \/ \E n \in Nodes, c \in Cells : YouBreakARuleTheServerKeeps(n, c)
  \/ \E n \in Nodes : YouRetry(n)
  \/ \E n \in Nodes : YouDrop(n)
  \/ \E n \in Nodes : AClockJumpsAhead(n)
  \/ \E n \in Nodes : SyncStarts(n)
  \/ \E n \in Nodes : ServerServes(n)
  \/ \E n \in Nodes : ClientReceives(n)
  \/ \E n \in Nodes : TimesOutOnALostMessage(n)
  \/ \E n \in Nodes : TimesOutOnASlowServer(n)
  \/ \E n \in Nodes : AppIsKilled(n)
  \/ \E m \in net : NetworkLosesAMessage(m)
  \/ ServerCompactsTheFeed
  \/ \E n \in Nodes : PhoneBacksUp(n)
  \/ \E n \in Nodes : PhoneRestoresTheBackup(n)
  \/ ServerBacksUp
  \/ ServerRestoresTheBackup

Fairness ==
  \A n \in Nodes :
    /\ WF_vars(SyncStarts(n))
    /\ WF_vars(ServerServes(n))
    /\ WF_vars(ClientReceives(n))
    /\ WF_vars(TimesOutOnALostMessage(n))

Spec == Init /\ [][Next]_vars /\ Fairness

EveryParkedChangeIsDropped == \A n \in Nodes : WF_vars(YouDrop(n))

SettledSpec == Spec /\ EveryParkedChangeIsDropped

AckedEditsAreStored ==
  \A n \in Nodes : \A ch \in pushed[n] : AtLeast(srv[ch.c], ch)

EveryLocalEditLands == dropped = {}

CellShowsItsNewestChange ==
  \A n \in Nodes, c \in Cells :
    LET newest == Newest(c, unpushed[n] \cup {acked[n][c]})
    IN \/ rep[n][c] = newest
       \/ /\ rep[n][c] \in parked[n].push
          /\ Later(rep[n][c], newest)

NoChangeRecordedTwice == \A e, f \in feed : e.ch = f.ch => e = f

NoRefusedPushHoldsBackOthers == collateral.push = {}

NoRefusedPushStopsThePull == collateral.pull = {}

NoUnreadableChangeHoldsBackOthers == collateral.read = {}

CellsNeverGoBack ==
  [][\/ \E n \in Nodes : PhoneRestoresTheBackup(n)
     \/ ServerRestoresTheBackup
     \/ \E n \in Nodes : \E ch \in parked[n].push : YouDropAPush(n, ch)
     \/ /\ \A n \in Nodes, c \in Cells : AtLeast(rep'[n][c], rep[n][c])
        /\ \A c \in Cells : AtLeast(srv'[c], srv[c])]_vars

EveryEditReachesTheServer ==
  <>[](\A ch \in made : ch.bad = "rule" \/ AtLeast(srv[ch.c], ch))

ReplicasConverge == <>[](\A n \in Nodes : rep[n] = srv)

====
