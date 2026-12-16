// The test script: who it's for, what each task asks, how the app knows it's done,
// and "budget": the fewest clicks it takes in this prototype (nav groups start collapsed).
// "done" gets the prototype state, the messages shown so far in this task, and the screens visited.
window.TEST = {
  title: 'Dacy: new navigation test',
  persona: 'owner',
  owner: 'Kynora',
  keep: 'We keep the recordings only until we’ve reviewed them, then delete them.',
  intro: 'You’re the owner of Ember & Oak Islington. Each task starts on Home. Talk out loud as you go: what you’re looking for, what you expect, what surprises you. There are no wrong answers. If you get stuck, that tells us something is wrong with the design, not with you.',
  practice: {
    id: 'practice', title: 'Practice',
    ask: 'How much has the restaurant sold today? Say the number out loud, then press Done.',
    budget: 0, selfReport: true
  },
  tasks: [
    {
      id: 'receive', title: 'Check in a delivery',
      ask: 'A delivery from Matthew Clark has just arrived at the back door. Check it in so stock is up to date.',
      budget: 2, expected: 'Home › Arriving today › Receive › Receive, bill later',
      done: (s, toasts) => toasts.some((t) => /Delivery received|Received · stock/.test(t))
    },
    {
      id: 'order', title: 'Order what’s running low',
      ask: 'Brioche buns are running low before a busy Friday. Order more, and send the orders to your suppliers.',
      budget: 3, expected: 'Home › Running low › Order sheet › Send orders › Send',
      done: (s, toasts) => toasts.some((t) => /orders? sent/i.test(t))
    },
    {
      id: 'variance', title: 'Find the stocktake gap',
      ask: 'Last week’s stocktake didn’t match what Dacy expected. Find out how much it was off by, and which item had the biggest gap. You don’t need to count anything.',
      budget: 3, expected: 'Food › Stock › See variance',
      done: (s) => !!(s.drawer && /^Stocktake · 7 Dec/.test(s.drawer.title || ''))
    },
    {
      id: 'shift', title: 'Give someone a shift',
      ask: 'Aisha Rahman can work Tuesday 15 December, 11:00 to 17:00. Give her that shift, and make sure she’s told about it.',
      budget: 6, expected: 'Operations › Rota › Aisha, Tue › Save › Publish › Publish',
      done: (s, toasts) => toasts.some((t) => /Rota published/.test(t))
    },
    {
      id: 'payroll', title: 'Get hours to payroll',
      ask: 'It’s the end of the week. Get this week’s staff hours to payroll.',
      budget: 5, expected: 'Operations › Rota › Timesheets › Send to payroll › Approve and send',
      done: (s, toasts) => toasts.some((t) => /Sent to payroll|Payroll exported/.test(t))
    },
    {
      id: 'foodcost', title: 'Why food cost went up',
      ask: 'Food cost has gone up this month. Find which ingredient got more expensive, and which dishes it affects.',
      budget: 3, expected: 'Business › Finance › Food cost',
      done: (s, toasts, screens) => screens.some((k) => /^finance\|Food cost/.test(k))
    },
    {
      id: 'rtw', title: 'Fill a missing document',
      ask: 'Aisha Rahman’s right to work document is missing. Upload it.',
      budget: 5, expected: 'Operations › Team › Aisha Rahman › Upload › Upload',
      done: (s, toasts) => toasts.some((t) => /Right to work uploaded|Document uploaded|Uploaded/.test(t))
    },
    {
      id: 'lookup', title: 'Look something up fast',
      ask: 'A supplier is on the phone. Quickly find how many brioche buns are in stock right now. Say the number out loud, then press Done.',
      budget: 1, expected: 'Search › the stock level shows in the result', selfReport: true
    }
  ],
  after: [
    'The left menu has four groups: Food, Customers, Operations and Business. Was everything where you expected? What wasn’t?',
    'Was there a name or label that made you hesitate?',
    'Was there anything you looked for and couldn’t find?',
    'If you could change one thing about how it’s organised, what would it be?'
  ]
};
