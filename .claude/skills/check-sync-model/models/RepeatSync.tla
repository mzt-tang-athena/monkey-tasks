---- MODULE RepeatSync ----
EXTENDS Naturals, FiniteSets, Sequences

CONSTANTS
  MaxWrites,
  Variant

NodeOrder == <<"desk", "phone">>

Nodes == {NodeOrder[i] : i \in 1..Len(NodeOrder)}

Rank(n) == CHOOSE i \in 1..Len(NodeOrder) : NodeOrder[i] = n

Cells == {"done", "nextDeleted", "nextTitle"}

None == [st |-> 0, nd |-> "none", c |-> "none", v |-> "none"]

Later(a, b) ==
  \/ a.st > b.st
  \/ /\ a.st = b.st
     /\ a.st > 0
     /\ Rank(a.nd) > Rank(b.nd)

Max(a, b) == IF a > b THEN a ELSE b

VARIABLES rep, srv, hlc, made, unticks, writes

vars == <<rep, srv, hlc, made, unticks, writes>>

Init ==
  /\ rep = [n \in Nodes |-> [c \in Cells |-> None]]
  /\ srv = [c \in Cells |-> None]
  /\ hlc = [n \in Nodes |-> 0]
  /\ made = {}
  /\ unticks = {}
  /\ writes = 0

Stamp(n, k, c, v) == [st |-> hlc[n] + k, nd |-> n, c |-> c, v |-> v]

Write(n, chs) ==
  /\ writes < MaxWrites
  /\ writes' = writes + 1
  /\ rep' = [rep EXCEPT ![n] = [c \in Cells |->
               IF \E ch \in chs : ch.c = c
                 THEN CHOOSE ch \in chs : ch.c = c
                 ELSE rep[n][c]]]
  /\ hlc' = [hlc EXCEPT ![n] = @ + Cardinality(chs)]
  /\ made' = made \cup chs

NextExists(n) == rep[n]["nextDeleted"].v = "no"

YouTickTheRepeat(n) ==
  /\ rep[n]["done"].v # "yes"
  /\ Write(n, IF NextExists(n)
                THEN {Stamp(n, 1, "done", "yes")}
                ELSE {Stamp(n, 1, "nextDeleted", "no"), Stamp(n, 2, "done", "yes")})
  /\ UNCHANGED <<srv, unticks>>

YouUntickTheRepeat(n) ==
  /\ rep[n]["done"].v = "yes"
  /\ LET tick == rep[n]["done"]
         untouched == \A c \in {"nextDeleted", "nextTitle"} : ~Later(rep[n][c], tick)
         removes == NextExists(n) /\ untouched /\ Variant # "untickKeepsNext"
         open == Stamp(n, 1, "done", "no")
         gone == Stamp(n, 2, "nextDeleted", "yes")
     IN /\ Write(n, IF removes THEN {open, gone} ELSE {open})
        /\ unticks' = IF removes THEN unticks \cup {[tick |-> tick, gone |-> gone]}
                      ELSE unticks
  /\ UNCHANGED srv

YouEditTheNextOccurrence(n) ==
  /\ NextExists(n)
  /\ Write(n, {Stamp(n, 1, "nextTitle", n)})
  /\ UNCHANGED <<srv, unticks>>

Merge(a, b) == [c \in Cells |-> IF Later(b[c], a[c]) THEN b[c] ELSE a[c]]

TopStamp(r) == LET sts == {r[c].st : c \in Cells} IN CHOOSE s \in sts : \A t \in sts : s >= t

PhonePushes(n) ==
  /\ srv' = Merge(srv, rep[n])
  /\ UNCHANGED <<rep, hlc, made, unticks, writes>>

PhonePulls(n) ==
  /\ rep' = [rep EXCEPT ![n] = Merge(rep[n], srv)]
  /\ hlc' = [hlc EXCEPT ![n] = Max(@, TopStamp(srv))]
  /\ UNCHANGED <<srv, made, unticks, writes>>

Next ==
  \/ \E n \in Nodes : YouTickTheRepeat(n)
  \/ \E n \in Nodes : YouUntickTheRepeat(n)
  \/ \E n \in Nodes : YouEditTheNextOccurrence(n)
  \/ \E n \in Nodes : PhonePushes(n)
  \/ \E n \in Nodes : PhonePulls(n)

Spec == Init /\ [][Next]_vars

UntickKeepsAnEditedNextOccurrence ==
  \A u \in unticks :
    srv["nextDeleted"] = u.gone =>
      ~\E e \in made : e.c = "nextTitle" /\ Later(e, u.tick)

====
