import type { Metadata } from "next";

import { Button } from "@/components/ui/Button";
import { CheckField, SelectField, TextField, WritingField } from "@/components/ui/Field";
import { Blank, Highlight, MarginNote, Notice, Simulated, Stamp, Tick } from "@/components/ui/Marks";
import { MarginRow, PageTitle, Sheet, Written } from "@/components/ui/Paper";

export const metadata: Metadata = { title: "How it looks" };

/**
 * A reference page showing every piece of the visual language in one place,
 * with real content. Screens are built by combining these pieces.
 */
export default function DesignPage() {
  return (
    <div>

      <PageTitle
        title={
          <>
            Seen by <Blank>0</Blank> people
          </>
        }
      >
        Nobody can find you here. There is no search, no feed and no list of people. A person sees your profile only
        when you choose them.
      </PageTitle>

      <Sheet className="mb-8">
        <div className="border-b border-rule px-4 py-4 sm:px-6">
          <p className="pencil mb-1">Your question</p>
          <p className="written text-[1.3125rem] leading-8">
            What did you learn about money from the home you grew up in? Give me one real example.
          </p>
        </div>

        <ol className="divide-y divide-rule">
          <MarginRow
            as="li"
            margin={
              <>
                <Tick />
                <MarginNote>specific</MarginNote>
              </>
            }
          >
            <p className="text-[0.9375rem] font-medium">
              Karthik, 27 <Stamp>degree checked</Stamp>
            </p>
            <Written ruled className="mt-1 pr-4">
              My father kept every bill in a steel box under the bed. I laughed at it until I had to prove a rent
              deposit in Marathahalli. Now I photograph mine, and I actually look at them.
            </Written>
            <div className="mt-3 flex flex-wrap items-center gap-2 pb-2">
              <Button variant="mark" small>
                Introduce myself
              </Button>
              <Button variant="line" small>
                Keep
              </Button>
              <Button variant="quiet" small>
                Pass
              </Button>
            </div>
          </MarginRow>

          <MarginRow as="li">
            <p className="text-[0.9375rem] font-medium">
              Arjun, 29 <Simulated>pasted in</Simulated>
            </p>
            <Written ruled className="mt-1 pr-4">
              I believe money is a tool and not a goal. My family taught me the value of saving and investing wisely
              for a secure future, and I try to maintain a healthy balance.
            </Written>
            <div className="mt-3 flex flex-wrap items-center gap-2 pb-2">
              <Button variant="mark" small>
                Introduce myself
              </Button>
              <Button variant="line" small>
                Keep
              </Button>
              <Button variant="quiet" small>
                Pass
              </Button>
            </div>
          </MarginRow>
        </ol>
      </Sheet>

      <h2 className="mb-3 text-[1.375rem]">Writing</h2>
      <Sheet className="mb-8 space-y-6 px-4 py-5 sm:px-6">
        <TextField id="email" label="Email address" type="email" placeholder="you@example.com" autoComplete="email" />
        <SelectField id="city" label="City you live in" defaultValue="bengaluru">
          <option value="bengaluru">Bengaluru</option>
          <option value="hyderabad">Hyderabad</option>
        </SelectField>
        <WritingField
          id="answer"
          label="Your answer"
          hint="Three or four lines. She reads eight of these, so say something only you could say."
          rows={4}
          defaultValue="We were not short of money, but nothing was ever bought without a reason. I still cannot buy shoes without telling someone why."
        />
        <CheckField id="college" hint="Leave this unticked and your college is never shown or stored.">
          Import my college from my eLitmus record <Simulated />
        </CheckField>
        <div className="flex flex-wrap items-center gap-3">
          <Button>Post my question</Button>
          <Button variant="line">Preview what he sees</Button>
          <Button variant="quiet">Not now</Button>
        </div>
      </Sheet>

      <h2 className="mb-3 text-[1.375rem]">Saying what happened</h2>
      <div className="space-y-3">
        <Notice>
          Your question is posted. It goes first to the 16 people who have been read least this month, and to everyone
          who fits after a day.
        </Notice>
        <Notice problem>You still have 3 answers to decide on. Pass the rest in one tap, or read them first.</Notice>
        <p>
          In Bengaluru last week there were <Highlight>4.3 answerers for every asker</Highlight>, and every answerer
          had one answer to give.
        </p>
      </div>
    </div>
  );
}
