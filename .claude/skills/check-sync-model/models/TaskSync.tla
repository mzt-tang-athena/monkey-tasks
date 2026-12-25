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

OldServer == Variant \in {"oldServer", "refusalSkipsThePull"}

Idle == [ph |-> "idle", batch |-> {}]

NoBackup == [rep |-> "none"]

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
  gen

vars == <<rep, unpushed, pushed, hlc, ahead, cursor, run, srv, feed, seqHigh,
          net, made, collateral, dropped, writes, faults, spent, backup,
          srvBackup, gen>>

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
                     "sbackup", "srestore"} |-> 0]
  /\ backup = [n \in Nodes |-> NoBackup]
  /\ srvBackup = NoBackup
  /\ gen = [n \in Nodes |-> 0]

Spend(k) == spent' = [spent EXCEPT ![k] = @ + 1]

Reopens(n) ==
  gen' = IF Variant = "nodeKeptOnOpen" THEN gen ELSE [gen EXCEPT ![n] = @ + 1]

LocalWrite(n, c, bad) ==
  LET ch == [st |-> hlc[n] + 1, nd |-> n, gen |-> gen[n], c |-> c, bad |-> bad]
  IN /\ writes < MaxWrites
     /\ writes' = writes + 1
     /\ rep' = IF Later(ch, rep[n][c]) THEN [rep EXCEPT ![n][c] = ch] ELSE rep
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

AClockJumpsAhead(n) ==
  /\ spent["ahead"] < MaxAhead
  /\ ~ahead[n]
  /\ Spend("ahead")
  /\ ahead' = [ahead EXCEPT ![n] = TRUE]
  /\ UNCHANGED <<rep, unpushed, pushed, hlc, cursor, run, srv, feed, seqHigh,
                 net, made, collateral, dropped, writes, faults, backup,
                 srvBackup, gen>>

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
                 gen>>

Reply(m, r) == IF m.cur THEN {r} ELSE {}

Taken(m, keep, r) ==
  /\ keep => faults < MaxFaults
  /\ faults' = IF keep THEN faults + 1 ELSE faults
  /\ net' = (IF keep THEN net ELSE net \ {m}) \cup Reply(m, r)

ServerTakesAPush(m, keep) ==
  /\ m.k = "push"
  /\ LET batch == m.batch
         refused == {ch \in batch : ch.bad = "ahead"}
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
                 dropped, writes, spent, backup, srvBackup, gen>>

ServerAnswersAPull(m, keep) ==
  /\ m.k = "pull"
  /\ Taken(m, keep, Msg("pullOk", m.nd, {}, 0,
                        {e \in feed : e.seq > m.since /\ ~Own(e.ch, m.nd, m.gen)},
                        MaxSeq))
  /\ UNCHANGED <<rep, unpushed, pushed, hlc, ahead, cursor, run, srv, feed,
                 seqHigh, made, collateral, dropped, writes, spent, backup,
                 srvBackup, gen>>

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
       THEN /\ UNCHANGED <<pushed, unpushed, ahead, hlc, rep, made>>
       ELSE /\ pushed' = [pushed EXCEPT ![n] = @ \cup m.batch]
            /\ Heals(n, unpushed[n] \ m.batch)
            /\ hlc' = [hlc EXCEPT ![n] = HealedHlc(n, unpushed[n] \ m.batch)]
            /\ rep' = [rep EXCEPT ![n] = HealedRep(n, unpushed[n] \ m.batch)]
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
                 made, dropped, writes, faults, spent, backup, srvBackup, gen>>

PullArrives(n, m) ==
  /\ m.k = "pullOk"
  /\ m.nd = n
  /\ m.cur
  /\ run[n].ph = "pull"
  /\ LET U == unpushed[n]
         base == HealedRep(n, U)
         incoming == {e.ch : e \in m.chs}
         unreadable == IF n = OldClient THEN {ch \in incoming : ch.bad = "newer"} ELSE {}
         usable == incoming \ unreadable
         Unguarded(c) ==
           LET T == {e \in m.chs : e.ch.c = c /\ e.ch \in usable}
           IN IF T = {} THEN base[c]
              ELSE (CHOOSE e \in T : \A f \in T :
                      e.seq > f.seq \/ (e.seq = f.seq /\ AtLeast(e.ch, f.ch))).ch
         Guarded(c) ==
           IF Later(Newest(c, usable), base[c]) THEN Newest(c, usable) ELSE base[c]
         top == IF incoming = {} THEN 0 ELSE MaxIn(incoming).st
     IN IF unreadable # {} /\ Variant = "wholePull"
          THEN /\ collateral' = [collateral EXCEPT !.read = @ \cup {ch \in incoming : ch.bad = "none"}]
               /\ UNCHANGED <<rep, hlc, cursor, unpushed, ahead, made>>
          ELSE /\ Heals(n, U)
               /\ rep' = [rep EXCEPT ![n] = [c \in Cells |->
                            IF Variant = "noStampGuard" THEN Unguarded(c) ELSE Guarded(c)]]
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
                 made, collateral, dropped, writes, spent, backup, srvBackup>>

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
                 srvBackup, gen>>

ServerCompactsTheFeed ==
  /\ spent["compact"] < MaxCompact
  /\ Spend("compact")
  /\ feed' = IF Variant = "compactKeepsFirst"
               THEN {e \in feed : \A f \in feed : f.ch.c = e.ch.c => e.seq <= f.seq}
               ELSE {e \in feed : e.ch = Newest(e.ch.c, {f.ch : f \in feed})}
  /\ UNCHANGED <<rep, unpushed, pushed, hlc, ahead, cursor, run, srv, seqHigh,
                 net, made, collateral, dropped, writes, faults, backup,
                 srvBackup, gen>>

PhoneBacksUp(n) ==
  /\ n = OldClient
  /\ spent["backup"] < MaxBackup
  /\ Spend("backup")
  /\ backup' = [backup EXCEPT ![n] = [rep |-> rep[n], unpushed |-> unpushed[n],
                                      pushed |-> pushed[n], cursor |-> cursor[n]]]
  /\ UNCHANGED <<rep, unpushed, pushed, hlc, ahead, cursor, run, srv, feed,
                 seqHigh, net, made, collateral, dropped, writes, faults,
                 srvBackup, gen>>

PhoneRestoresTheBackup(n) ==
  /\ backup[n] # NoBackup
  /\ spent["restore"] < MaxBackup
  /\ Spend("restore")
  /\ rep' = [rep EXCEPT ![n] = backup[n].rep]
  /\ unpushed' = [unpushed EXCEPT ![n] = backup[n].unpushed]
  /\ pushed' = [pushed EXCEPT ![n] = backup[n].pushed]
  /\ cursor' = [cursor EXCEPT ![n] = backup[n].cursor]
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
                 backup, gen>>

ServerRestoresTheBackup ==
  /\ srvBackup # NoBackup
  /\ spent["srestore"] < MaxServerBackup
  /\ Spend("srestore")
  /\ srv' = srvBackup.srv
  /\ feed' = srvBackup.feed
  /\ seqHigh' = srvBackup.seqHigh
  /\ UNCHANGED <<rep, unpushed, pushed, hlc, ahead, cursor, run, net, made,
                 collateral, dropped, writes, faults, backup, srvBackup, gen>>

ClientReceives(n) ==
  \E m \in net : PushAccepted(n, m) \/ PushRefused(n, m) \/ PullArrives(n, m)

ServerServes(n) ==
  \E m \in net, keep \in BOOLEAN :
    /\ m.nd = n
    /\ ServerTakesAPush(m, keep) \/ ServerAnswersAPull(m, keep)

Next ==
  \/ \E n \in Nodes, c \in Cells : YouEditATask(n, c)
  \/ \E n \in Nodes, c \in Cells : NewerAppWritesANewField(n, c)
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

AckedEditsAreStored ==
  \A n \in Nodes : \A ch \in pushed[n] : AtLeast(srv[ch.c], ch)

EveryLocalEditLands == dropped = {}

NoChangeRecordedTwice == \A e, f \in feed : e.ch = f.ch => e = f

NoRefusedPushHoldsBackOthers == collateral.push = {}

NoRefusedPushStopsThePull == collateral.pull = {}

NoUnreadableChangeHoldsBackOthers == collateral.read = {}

CellsNeverGoBack ==
  [][\/ \E n \in Nodes : PhoneRestoresTheBackup(n)
     \/ ServerRestoresTheBackup
     \/ /\ \A n \in Nodes, c \in Cells : AtLeast(rep'[n][c], rep[n][c])
        /\ \A c \in Cells : AtLeast(srv'[c], srv[c])]_vars

EveryEditReachesTheServer == <>[](\A ch \in made : AtLeast(srv[ch.c], ch))

ReplicasConverge == <>[](\A n \in Nodes : rep[n] = srv)

====
