---- MODULE KeptChange ----
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS
  MaxOutside,
  MaxKills,
  Variant

Text(time, line) == [time |-> time, line |-> line]

Old == Text("9:00", "milk")
Early == Text("8:00", "early")
Noon == Text("12:00", "noon")
Theirs == Text("23:00", "theirs")

Nothing == Text("", "")

Targets == {Text("9:00", "oat milk"), Nothing}

StartNotes == {
  <<Early, Old, Noon>>,
  <<Early, Old>>,
  <<Old, Noon>>,
  <<Old>>,
  <<Old, Old, Noon>>
}

VARIABLES
  note,
  app,
  kept,
  landed,
  outside,
  kills,
  asked,
  removed,
  forgotten

vars == <<note, app, kept, landed, outside, kills, asked, removed, forgotten>>

NoChange == [is |-> "none"]

TextsOf(blocks) == [i \in 1..Len(blocks) |-> blocks[i].text]

Block(text, by) == [text |-> text, by |-> by]

Without(s, i) == SubSeq(s, 1, i - 1) \o SubSeq(s, i + 1, Len(s))

With(s, i, x) == SubSeq(s, 1, i - 1) \o <<x>> \o SubSeq(s, i, Len(s))

Put(s, i, x) == [s EXCEPT ![i] = x]

Above(s, i) == IF i = 1 THEN Nothing ELSE s[i - 1]

Below(s, i) == IF i = Len(s) THEN Nothing ELSE s[i + 1]

Copies(s, text) == Cardinality({i \in 1..Len(s) : s[i] = text})

InPage(text, page) == \E i \in 1..Len(page) : page[i] = text

MayBeItself(text, page) ==
  /\ Variant # "oneNeighbourIsEnough"
  /\ text # Nothing
  /\ ~InPage(text, page)
  /\ text.time = Old.time \/ text.line = Old.line

FoundAt(texts, page, at) ==
  LET own == {i \in 1..Len(texts) : texts[i] = Old}
      above == Above(page, at)
      below == Below(page, at)
      both == {i \in own : Above(texts, i) = above /\ Below(texts, i) = below}
      one == {i \in own :
                \/ Above(texts, i) = above /\ ~MayBeItself(Below(texts, i), page)
                \/ /\ below # Nothing
                   /\ Below(texts, i) = below
                   /\ ~MayBeItself(Above(texts, i), page)}
      hasTwin == Copies(page, Old) > 1 \/ Cardinality(own) > 1
      found == IF both # {} THEN both ELSE IF hasTwin THEN {} ELSE one
  IN IF texts = page THEN {at}
     ELSE IF Cardinality(found) = 1 THEN found ELSE {}

TakenOut(texts, page, at) ==
  /\ FoundAt(texts, page, at) = {}
  /\ Copies(page, Old) > 1 => Copies(texts, Old) < Copies(page, Old)
  /\ LET framed == <<Nothing>> \o texts \o <<Nothing>>
     IN \E i \in 1..(Len(framed) - 1) :
          framed[i] = Above(page, at) /\ framed[i + 1] = Below(page, at)

ShowsTheSave(texts, change) ==
  IF change.to = Nothing
    THEN TakenOut(texts, change.page, change.at)
    ELSE /\ InPage(change.to, texts)
         /\ FoundAt(texts, change.page, change.at) = {}

Applied(blocks, i, to) ==
  IF to = Nothing THEN Without(blocks, i) ELSE Put(blocks, i, Block(to, "app"))

OnlyOthersWrote(blocks, text) ==
  \A i \in 1..Len(blocks) : blocks[i].text = text => blocks[i].by = "other"

Init ==
  /\ \E start \in StartNotes : note = [i \in 1..Len(start) |-> Block(start[i], "start")]
  /\ app = "open"
  /\ kept = NoChange
  /\ landed = FALSE
  /\ outside = 0
  /\ kills = 0
  /\ asked = FALSE
  /\ removed = FALSE
  /\ forgotten = FALSE

YouChangeABlock ==
  /\ app = "open"
  /\ kept = NoChange
  /\ outside = 0
  /\ ~landed
  /\ \E i \in 1..Len(note), to \in Targets :
       /\ note[i].text = Old
       /\ kept' = [is |-> "waiting", page |-> TextsOf(note), at |-> i, to |-> to,
                   save |-> "unsent", strayed |-> FALSE]
  /\ UNCHANGED <<note, app, landed, outside, kills, asked, removed, forgotten>>

TheSaveStarts ==
  /\ app = "open"
  /\ kept # NoChange
  /\ kept.save = "unsent"
  /\ outside = 0
  /\ app' = "saving"
  /\ kept' = [kept EXCEPT !.save = "unanswered"]
  /\ UNCHANGED <<note, landed, outside, kills, asked, removed, forgotten>>

TheBytesLand ==
  /\ app = "saving"
  /\ note' = Applied(note, kept.at, kept.to)
  /\ landed' = TRUE
  /\ app' = "written"
  /\ UNCHANGED <<kept, outside, kills, asked, removed, forgotten>>

TheSaveSucceeds ==
  /\ app = "written"
  /\ kept' = NoChange
  /\ app' = "open"
  /\ UNCHANGED <<note, landed, outside, kills, asked, removed, forgotten>>

TheSaveReportsAnError ==
  /\ app \in {"saving", "written"}
  /\ app' = "waiting"
  /\ kept' = [kept EXCEPT !.save =
                IF app = "saving" THEN "missing"
                ELSE IF Variant = "deletionLeavesNoAnswer" /\ kept.to = Nothing THEN "missing"
                ELSE "landed"]
  /\ UNCHANGED <<note, landed, outside, kills, asked, removed, forgotten>>

TheAppIsKilled ==
  /\ app \notin {"dead"}
  /\ kills < MaxKills
  /\ kills' = kills + 1
  /\ app' = "dead"
  /\ UNCHANGED <<note, kept, landed, outside, asked, removed, forgotten>>

Asks(change) ==
  IF Variant = "startForgetsItAsked" THEN change ELSE [change EXCEPT !.strayed = TRUE]

TheAppStarts ==
  /\ app = "dead"
  /\ IF kept = NoChange
       THEN /\ app' = "open"
            /\ UNCHANGED <<note, kept, landed, removed, forgotten>>
     ELSE LET texts == TextsOf(note)
              found == FoundAt(texts, kept.page, kept.at)
              isKnown == kept.save # "unanswered" \/ Variant = "startTrustsTheOldBlock"
              isDone == kept.save = "landed"
                          \/ (kept.save = "unanswered" /\ ShowsTheSave(texts, kept))
          IN IF isDone
               THEN /\ kept' = NoChange
                    /\ app' = "open"
                    /\ forgotten' = (~landed /\ \E i \in 1..Len(note) : note[i].by = "start" /\ note[i].text = Old
                                               /\ Copies(texts, Old) >= Copies(kept.page, Old))
                    /\ UNCHANGED <<note, landed, removed>>
             ELSE IF isKnown /\ ~kept.strayed /\ found # {}
               THEN LET i == CHOOSE x \in found : TRUE
                    IN /\ removed' = OnlyOthersWrote(note, Old)
                       /\ note' = Applied(note, i, kept.to)
                       /\ landed' = TRUE
                       /\ kept' = NoChange
                       /\ app' = "open"
                       /\ UNCHANGED forgotten
             ELSE /\ kept' = Asks(kept)
                  /\ app' = "asking"
                  /\ UNCHANGED <<note, landed, removed, forgotten>>
  /\ asked' = (asked \/ app' = "asking")
  /\ UNCHANGED <<outside, kills>>

YouAnswer ==
  /\ app = "asking"
  /\ kept' = NoChange
  /\ app' = "open"
  /\ asked' = FALSE
  /\ UNCHANGED <<note, landed, outside, kills, removed, forgotten>>

SettledBy(blocks) ==
  IF ~landed /\ ~asked /\ kept # NoChange /\ TextsOf(blocks) = kept.page
    THEN [i \in 1..Len(blocks) |-> Block(blocks[i].text, "start")]
    ELSE blocks

AnotherDeviceWrites(blocks) ==
  /\ app = "dead"
  /\ outside < MaxOutside
  /\ outside' = outside + 1
  /\ note' = SettledBy(blocks)
  /\ UNCHANGED <<app, kept, landed, kills, asked, removed, forgotten>>

AnotherDeviceAddsTheOldText ==
  \E i \in 1..(Len(note) + 1) : AnotherDeviceWrites(With(note, i, Block(Old, "other")))

AnotherDeviceUndoesAChange ==
  \E i \in 1..Len(note) :
    /\ note[i].by # "start"
    /\ note[i].text # Old
    /\ AnotherDeviceWrites(Put(note, i, Block(Old, "other")))

AnotherDeviceRewordsABlock ==
  \E i \in 1..Len(note) :
    AnotherDeviceWrites(Put(note, i, Block(Text(note[i].text.time, "reworded"), "other")))

AnotherDeviceRetimesABlock ==
  \E i \in 1..Len(note) :
    AnotherDeviceWrites(Put(note, i, Block(Text("9:30", note[i].text.line), "other")))

AnotherDeviceTakesABlockOut ==
  \E i \in 1..Len(note) : AnotherDeviceWrites(Without(note, i))

AnotherDeviceAddsItsOwn ==
  AnotherDeviceWrites(Append(note, Block(Theirs, "other")))

Rests ==
  /\ app \in {"open", "waiting"}
  /\ UNCHANGED vars

Next ==
  \/ YouChangeABlock
  \/ TheSaveStarts
  \/ TheBytesLand
  \/ TheSaveSucceeds
  \/ TheSaveReportsAnError
  \/ TheAppIsKilled
  \/ TheAppStarts
  \/ YouAnswer
  \/ AnotherDeviceAddsTheOldText
  \/ AnotherDeviceUndoesAChange
  \/ AnotherDeviceRewordsABlock
  \/ AnotherDeviceRetimesABlock
  \/ AnotherDeviceTakesABlockOut
  \/ AnotherDeviceAddsItsOwn
  \/ Rests

Spec == Init /\ [][Next]_vars

NoOtherTextGoesUnasked == ~removed

NoChangeIsForgotten == ~forgotten

====
