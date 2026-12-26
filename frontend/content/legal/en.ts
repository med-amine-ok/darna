import type { LegalContent } from "./types";

const content: LegalContent = {
  privacy: {
    title: "Privacy policy",
    description: "What personal data BLADUS collects, why, who receives it, and how to get a copy or have it erased.",
    intro:
      "This page explains what BLADUS knows about you, why we need it, who else receives it and what you can ask us to do. We do not sell personal data and we do not show advertising.",
    sections: [
      {
        id: "controller",
        title: "Who is responsible",
        blocks: [
          "BLADUS decides how your data is used on this website. Write to [support@bladus.dz](mailto:support@bladus.dz) for any question about your data. Our company details are in the [Terms of service](/terms#operator).",
        ],
      },
      {
        id: "data",
        title: "What we collect and why",
        blocks: [
          {
            table: {
              head: ["Data", "Why we need it"],
              rows: [
                ["Account: name, email, phone, date of birth, password (stored only as a one-way hash), language", "To open and protect your account, check that you are an adult, and contact you about your bookings"],
                ["Profile, if you fill it in: photo, short text, spoken languages, home town", "To present you to the hosts and guests you deal with"],
                ["Bookings: dates, guests, prices, cancellations, refunds, disputes", "To carry out the booking and keep records of it"],
                ["Messages and the files you attach", "To deliver them, handle disputes and prevent fraud"],
                ["Reviews and reports", "To publish reviews of real stays and act on reports"],
                ["Host file: identity document and its number, and for organisations the trade register, tax card or tourism licence", "To check who hosts are before their offers go online"],
                ["Host wallet: deposits, commission, invoices", "To run the commission account and meet accounting duties"],
                ["Technical data: IP address, browser, time of sign-in, security logs", "To keep accounts safe and stop abuse"],
                ["Your position, only if you allow it in the browser", "To search near you or place a listing on the map"],
              ],
            },
          },
          "If you sign in with Google, we receive your name, your email address and a Google account identifier. We never see your Google password.",
          "We rely on the contract with you for accounts and bookings, on our legal duties for accounting, on our interest in a safe platform for security, and on your consent for optional things such as performance measurement.",
        ],
      },
      {
        id: "sharing",
        title: "Who sees your data",
        blocks: [
          {
            list: [
              "The other side of a booking. Hosts and guests see your public name and your messages. Phone numbers and the exact address are shown only once a booking is confirmed.",
              "Everyone, for public pages: your public profile, your listings and the reviews you publish.",
              "BLADUS staff, according to their role. They can open conversations to give support, settle a dispute or investigate abuse. Identity documents are open only to the verification team.",
              "The companies that run our technical services, listed below. They work on our instructions.",
              "Authorities, when the law requires it.",
            ],
          },
          {
            table: {
              head: ["Provider", "Role"],
              rows: [
                ["Vercel", "Hosts the website"],
                ["Render", "Hosts the server and its cache"],
                ["Neon", "Hosts the database"],
                ["Cloudinary", "Stores photos and documents"],
                ["GitHub", "Keeps encrypted database backups for 30 days"],
                ["Google", "Sign-in with Google, only if you choose it"],
                ["Twilio or Infobip", "Sends text messages with codes"],
                ["OpenFreeMap", "Delivers map images: it receives your IP address when you open a map"],
              ],
            },
          },
        ],
      },
      {
        id: "transfers",
        title: "Data outside Algeria",
        blocks: [
          "Our database and server are in the United States, and the providers above may process data in other countries. This means your data leaves Algeria when you use BLADUS. Connections are encrypted and access is limited to the people and services that need it.",
        ],
      },
      {
        id: "retention",
        title: "How long we keep it",
        blocks: [
          {
            list: [
              "Account and profile: while your account is open.",
              "Bookings, deposits and invoices: as long as accounting and tax law requires, even after the account is closed.",
              "Messages, reviews and security logs: as long as they are needed for the service, for disputes and for security.",
              "Host documents: as long as they are needed to verify the host. A host may ask us to delete them earlier.",
              "Encrypted backups: 30 days.",
            ],
          },
        ],
      },
      {
        id: "rights",
        title: "Your rights",
        blocks: [
          "You can see and correct most of your data in your [settings](/settings). You can also ask for a copy of your data or for your account to be closed and your data erased, from the same page or by email. We answer within 30 days.",
          "When an account is erased we remove your name, contact details, profile text and sign-in data. Booking and accounting records stay, linked to an anonymous number.",
          "You may object to a use of your data or withdraw a consent at any time. If our answer does not satisfy you, you can contact the national authority for the protection of personal data in Algeria (ANPDP).",
        ],
      },
      {
        id: "emails",
        title: "Emails and texts",
        blocks: [
          "Messages about a booking, a refund decision or your security are part of the service. Other emails, such as a reminder to leave a review, carry an unsubscribe link and can be switched off in your [notification preferences](/notifications). We do not send advertising emails. If that changes, we will ask for your consent first.",
        ],
      },
      {
        id: "security",
        title: "Security",
        blocks: [
          "Connections are encrypted, passwords are hashed, documents are private and access by staff is logged. No system is perfect: if a leak puts you at risk, we will tell you and the authority.",
        ],
      },
      {
        id: "minors",
        title: "Minors",
        blocks: ["BLADUS is for adults aged 18 or over. If you think a minor has opened an account, write to us and we will close it."],
      },
      {
        id: "changes",
        title: "Changes",
        blocks: ["We change this page when the platform changes. The date at the top shows the latest version."],
      },
    ],
  },
  terms: {
    title: "Terms of service",
    description: "The rules for using BLADUS as a guest or a host: bookings, payment, commission, conduct and responsibility.",
    intro: "These terms are the agreement between you and BLADUS. By creating an account or making a booking, you accept them.",
    sections: [
      {
        id: "operator",
        title: "Who we are",
        blocks: ["BLADUS is an online platform where hosts and travel agencies in Algeria offer homes, experiences and guided trips. Contact: [support@bladus.dz](mailto:support@bladus.dz)."],
      },
      {
        id: "role",
        title: "What BLADUS does, and does not do",
        blocks: [
          "BLADUS publishes offers, passes on booking requests and messages, and helps when something goes wrong. The stay, experience or trip itself is provided by the host or agency. The contract for it is between the guest and that host.",
          "We check the identity of hosts and review listings before they are published. This lowers the risk but is not a guarantee of the quality of a stay. BLADUS does not sell insurance.",
        ],
      },
      {
        id: "account",
        title: "Your account",
        blocks: [
          {
            list: [
              "You must be at least 18.",
              "The information you give must be true and up to date.",
              "Keep your password secret. You are responsible for what is done with your account until you tell us it was misused.",
              "One person, one account.",
            ],
          },
        ],
      },
      {
        id: "booking",
        title: "Bookings",
        blocks: [
          "Some offers are confirmed at once. For others the host has a limited time to answer, normally 24 hours, and a request without an answer expires free of charge. The booking is made when BLADUS shows it as confirmed.",
          "The dates, price, cancellation policy and house rules shown when you book are the ones that apply. A later change to the listing does not change your booking.",
        ],
      },
      {
        id: "payment",
        title: "Prices and payment",
        blocks: [
          "Prices are in Algerian dinars. Before you book, you see the full amount: the host's price, any discount, the cleaning fee if there is one, taxes if there are any, and the total. BLADUS adds no fee for guests.",
          "Guests pay the host directly, as agreed with the host. BLADUS does not collect or hold this money and never asks for card details. Euro amounts are only an indication.",
        ],
      },
      {
        id: "cancellation",
        title: "Cancellations and refunds",
        blocks: ["Each offer has a flexible, moderate or strict policy, shown before you book. The full rules are in the [Refund policy](/refunds), which is part of these terms."],
      },
      {
        id: "hosts",
        title: "Rules for hosts",
        blocks: [
          {
            list: [
              "You must have the right to offer the place or activity, and hold the permits, registrations and insurance the law requires.",
              "Your description, photos and prices must be accurate. Show every compulsory cost in the price or the cleaning fee: asking the guest for more on arrival is not allowed.",
              "You declare your income and your guests to the authorities where the law requires it.",
              "BLADUS takes a commission on confirmed bookings, at the rate shown in your host area. It is taken from the deposit in your host wallet and is not added to the guest's price.",
              "If a refund is due to a guest, you pay it directly and on time. While a refund is overdue, you cannot accept new requests.",
            ],
          },
        ],
      },
      {
        id: "respect",
        title: "Respect and equal treatment",
        blocks: [
          "Treat people with respect. Refusing or treating someone differently because of origin, skin colour, sex, disability, religion or opinion is not allowed. Violence, harassment, fraud, and illegal activities are not allowed either.",
          "Do not copy the site automatically, attack it, or use it to send unwanted messages.",
        ],
      },
      {
        id: "reviews",
        title: "Reviews",
        blocks: [
          "Only a guest with a booking on BLADUS can review it, once, within 14 days after check-out. We do not write, buy or reward reviews, and we do not remove one because it is negative. We may hide a review that is insulting, unlawful, reveals private data or is unrelated to the stay.",
        ],
      },
      {
        id: "content",
        title: "Your content",
        blocks: ["Your texts and photos stay yours. You allow BLADUS to show them on the platform and to present your offer. Only post content you have the right to use."],
      },
      {
        id: "suspension",
        title: "Suspension and closing",
        blocks: ["You can close your account at any time in your [settings](/settings). We may suspend a listing or an account that breaks these terms or the law. We give the reason, unless the law or safety prevents it, and you can contest it by writing to us."],
      },
      {
        id: "liability",
        title: "Responsibility",
        blocks: ["BLADUS is responsible for its own service. The host is responsible for the stay or activity, and each user for their own acts. Nothing in these terms limits rights that the law gives you as a consumer or liability that cannot be excluded by law."],
      },
      {
        id: "law",
        title: "Law and disputes",
        blocks: ["These terms follow Algerian law. Write to us first: most problems can be solved together. If not, the competent Algerian courts decide."],
      },
      {
        id: "changes",
        title: "Changes",
        blocks: ["We may update these terms. The date at the top shows the latest version. Bookings already made keep the terms they were made under."],
      },
    ],
  },
  refunds: {
    title: "Refund policy",
    description: "How much you get back when a BLADUS booking is cancelled, who pays it and when.",
    intro: "How much you get back depends on the policy of the offer and on when the booking is cancelled. You see the exact amount before you confirm a cancellation.",
    sections: [
      {
        id: "who-pays",
        title: "Who pays the refund",
        blocks: ["You pay the host directly, so the host also refunds you directly. BLADUS calculates the amount, records it and follows it up, but does not hold the money. If you have not paid the host yet, there is nothing to refund."],
      },
      {
        id: "guest",
        title: "If the guest cancels",
        blocks: [
          {
            table: {
              head: ["Policy", "100% back", "50% back", "Nothing back"],
              rows: [
                ["Flexible", "Up to 1 day before arrival", "On the arrival day, before check-in time", "After check-in time"],
                ["Moderate", "Up to 5 days before", "From 4 days to 1 day before", "On the arrival day"],
                ["Strict", "Up to 14 days before", "From 13 to 7 days before", "Within 6 days"],
              ],
            },
          },
          "The percentage applies to the price of the stay, experience or trip. Days are calendar days in Algeria. For trips and experiences, the day of departure counts as the arrival day.",
          "The cleaning fee and any taxes are always refunded in full when you cancel before check-in time.",
          "You cancel from [your trips](/trips). After check-in time, write to [support@bladus.dz](mailto:support@bladus.dz).",
        ],
      },
      {
        id: "host",
        title: "If the host cancels",
        blocks: ["You get back everything you paid, whatever the policy. A request that is refused or expires costs you nothing."],
      },
      {
        id: "problem",
        title: "If the stay is not as described",
        blocks: ["Tell the host at once through messages, then open a dispute from [your trips](/trips), at the latest 14 days after check-out. Add photos if you can. Our team hears both sides and can decide on a full refund, a partial refund or none."],
      },
      {
        id: "deadline",
        title: "When you are refunded",
        blocks: [
          "The host has 7 days from the cancellation to refund you. You then confirm in your trips that the money arrived, or tell us that it did not.",
          "While a refund is overdue, the host cannot accept new requests and our team is informed.",
        ],
      },
      {
        id: "commission",
        title: "For hosts: commission",
        blocks: ["When a guest cancels, part of the commission is returned to you, in line with the refund. When you cancel, the whole commission is returned. For unused money in your host wallet, write to support."],
      },
    ],
  },
  cookies: {
    title: "Cookie policy",
    description: "The cookies and browser storage BLADUS uses, and how to change your choice.",
    intro: "Cookies are small files a website keeps in your browser. BLADUS uses few of them, and none for advertising or for following you on other sites.",
    sections: [
      {
        id: "necessary",
        title: "Necessary: always on",
        blocks: [
          "The site cannot work without these, or they remember something you chose yourself.",
          {
            table: {
              head: ["Name", "Purpose", "Duration"],
              rows: [
                ["bladus_api_token, darna_session", "Keep you signed in", "30 days, or until the browser closes if you untick \"Keep me signed in\""],
                ["Two-step and Google sign-in cookies", "Protect a sign-in in progress", "A few minutes"],
                ["NEXT_LOCALE", "Remembers your language", "Until the browser closes"],
                ["darna_mode", "Remembers guest or host view", "1 year"],
                ["bladus_consent", "Remembers your cookie choice", "6 months"],
                ["Display choices in browser storage", "Total price view, reduced motion", "Until you delete them"],
              ],
            },
          },
        ],
      },
      {
        id: "measurement",
        title: "Performance measurement: only if you accept",
        blocks: ["If you accept, your browser sends us loading times, the type of page and the kind of connection. We use them to make the site faster. They go only to BLADUS and its website host, contain no name or account, and set no cookie of their own. If you refuse, nothing is sent and the site works the same."],
      },
      {
        id: "third-parties",
        title: "Other services",
        blocks: ["Maps load images from OpenFreeMap, which receives your IP address when you open a map. If you choose to sign in with Google, you go to a Google page that uses Google's own cookies."],
      },
      {
        id: "choice",
        title: "Change your choice",
        blocks: ["Use the button on this page or the “Cookie settings” link at the bottom of the site. You can also delete cookies in your browser: you will then be signed out."],
      },
    ],
  },
};

export default content;
