import type { LegalContent } from "./types";

const content: LegalContent = {
  privacy: {
    title: "Politique de confidentialité",
    description: "Les données personnelles que BLADUS collecte, pourquoi, qui les reçoit, et comment en obtenir une copie ou les faire effacer.",
    intro:
      "Cette page explique ce que BLADUS sait de vous, pourquoi nous en avons besoin, qui d'autre le reçoit et ce que vous pouvez nous demander. Nous ne vendons pas de données personnelles et n'affichons pas de publicité.",
    sections: [
      {
        id: "controller",
        title: "Qui est responsable",
        blocks: [
          "BLADUS décide de l'usage de vos données sur ce site. Écrivez à [support@bladus.dz](mailto:support@bladus.dz) pour toute question. Les informations sur l'entreprise figurent dans les [Conditions d'utilisation](/terms#operator).",
        ],
      },
      {
        id: "data",
        title: "Ce que nous collectons et pourquoi",
        blocks: [
          {
            table: {
              head: ["Données", "Pourquoi"],
              rows: [
                ["Compte : nom, e-mail, téléphone, date de naissance, mot de passe (conservé uniquement sous forme d'empreinte irréversible), langue", "Ouvrir et protéger votre compte, vérifier que vous êtes majeur et vous contacter au sujet de vos réservations"],
                ["Profil, si vous le remplissez : photo, court texte, langues parlées, commune", "Vous présenter aux hôtes et voyageurs avec qui vous échangez"],
                ["Réservations : dates, voyageurs, prix, annulations, remboursements, litiges", "Exécuter la réservation et en garder la trace"],
                ["Messages et fichiers joints", "Les transmettre, traiter les litiges et prévenir la fraude"],
                ["Avis et signalements", "Publier des avis sur des séjours réels et traiter les signalements"],
                ["Dossier d'hôte : pièce d'identité et son numéro et, pour les organisations, registre de commerce, carte fiscale ou licence de tourisme", "Vérifier qui sont les hôtes avant la mise en ligne de leurs offres"],
                ["Portefeuille d'hôte : dépôts, commission, factures", "Tenir le compte de commission et respecter les obligations comptables"],
                ["Données techniques : adresse IP, navigateur, heure de connexion, journaux de sécurité", "Protéger les comptes et empêcher les abus"],
                ["Votre position, seulement si vous l'autorisez dans le navigateur", "Chercher près de vous ou placer une annonce sur la carte"],
              ],
            },
          },
          "Si vous vous connectez avec Google, nous recevons votre nom, votre adresse e-mail et un identifiant de compte Google. Nous ne voyons jamais votre mot de passe Google.",
          "Nous nous appuyons sur le contrat conclu avec vous pour le compte et les réservations, sur nos obligations légales pour la comptabilité, sur notre intérêt à offrir une plateforme sûre pour la sécurité, et sur votre consentement pour ce qui est facultatif, comme la mesure des performances.",
        ],
      },
      {
        id: "sharing",
        title: "Qui voit vos données",
        blocks: [
          {
            list: [
              "L'autre partie d'une réservation. Hôtes et voyageurs voient votre nom public et vos messages. Les numéros de téléphone et l'adresse exacte ne sont visibles qu'une fois la réservation confirmée.",
              "Tout le monde, pour les pages publiques : votre profil public, vos annonces et les avis que vous publiez.",
              "L'équipe BLADUS, selon le rôle de chacun. Elle peut ouvrir une conversation pour vous aider, régler un litige ou enquêter sur un abus. Seule l'équipe de vérification accède aux pièces d'identité.",
              "Les entreprises qui font fonctionner nos services techniques, listées ci-dessous. Elles agissent sur nos instructions.",
              "Les autorités, lorsque la loi l'exige.",
            ],
          },
          {
            table: {
              head: ["Prestataire", "Rôle"],
              rows: [
                ["Vercel", "Héberge le site"],
                ["Render", "Héberge le serveur et son cache"],
                ["Neon", "Héberge la base de données"],
                ["Cloudinary", "Conserve les photos et les documents"],
                ["GitHub", "Garde les sauvegardes chiffrées de la base pendant 30 jours"],
                ["Google", "Connexion avec Google, seulement si vous la choisissez"],
                ["Twilio ou Infobip", "Envoie les codes par SMS"],
                ["OpenFreeMap", "Fournit les images des cartes : reçoit votre adresse IP quand vous ouvrez une carte"],
              ],
            },
          },
        ],
      },
      {
        id: "transfers",
        title: "Données hors d'Algérie",
        blocks: [
          "Notre base de données et notre serveur se trouvent aux États-Unis, et les prestataires ci-dessus peuvent traiter des données dans d'autres pays. Vos données quittent donc l'Algérie lorsque vous utilisez BLADUS. Les connexions sont chiffrées et l'accès est limité aux personnes et services qui en ont besoin.",
        ],
      },
      {
        id: "retention",
        title: "Combien de temps nous les gardons",
        blocks: [
          {
            list: [
              "Compte et profil : tant que votre compte est ouvert.",
              "Réservations, dépôts et factures : aussi longtemps que l'exige le droit comptable et fiscal, même après la fermeture du compte.",
              "Messages, avis et journaux de sécurité : tant qu'ils sont utiles au service, aux litiges et à la sécurité.",
              "Documents d'hôte : tant qu'ils sont nécessaires pour vérifier l'hôte. Un hôte peut demander leur suppression plus tôt.",
              "Sauvegardes chiffrées : 30 jours.",
            ],
          },
        ],
      },
      {
        id: "rights",
        title: "Vos droits",
        blocks: [
          "Vous pouvez consulter et corriger la plupart de vos données dans vos [paramètres](/settings). Vous pouvez aussi demander une copie de vos données, ou la fermeture de votre compte et l'effacement de vos données, depuis la même page ou par e-mail. Nous répondons sous 30 jours.",
          "Quand un compte est effacé, nous supprimons votre nom, vos coordonnées, le texte de votre profil et vos données de connexion. Les réservations et la comptabilité restent, liées à un numéro anonyme.",
          "Vous pouvez vous opposer à un usage de vos données ou retirer un consentement à tout moment. Si notre réponse ne vous convient pas, vous pouvez saisir l'autorité nationale de protection des données à caractère personnel (ANPDP).",
        ],
      },
      {
        id: "emails",
        title: "E-mails et SMS",
        blocks: [
          "Les messages sur une réservation, une décision de remboursement ou votre sécurité font partie du service. Les autres e-mails, comme l'invitation à laisser un avis, contiennent un lien de désabonnement et se désactivent dans vos [préférences de notification](/notifications). Nous n'envoyons pas d'e-mails publicitaires. Si cela change, nous demanderons d'abord votre accord.",
        ],
      },
      {
        id: "security",
        title: "Sécurité",
        blocks: [
          "Les connexions sont chiffrées, les mots de passe sont hachés, les documents sont privés et leur consultation par l'équipe est journalisée. Aucun système n'est parfait : si une fuite vous met en danger, nous vous préviendrons, ainsi que l'autorité.",
        ],
      },
      {
        id: "minors",
        title: "Mineurs",
        blocks: ["BLADUS s'adresse aux personnes de 18 ans ou plus. Si vous pensez qu'un mineur a ouvert un compte, écrivez-nous et nous le fermerons."],
      },
      {
        id: "changes",
        title: "Modifications",
        blocks: ["Nous modifions cette page quand la plateforme change. La date en haut indique la dernière version."],
      },
    ],
  },
  terms: {
    title: "Conditions d'utilisation",
    description: "Les règles d'usage de BLADUS pour les voyageurs et les hôtes : réservations, paiement, commission, conduite et responsabilité.",
    intro: "Ces conditions forment l'accord entre vous et BLADUS. En créant un compte ou en réservant, vous les acceptez.",
    sections: [
      {
        id: "operator",
        title: "Qui sommes-nous",
        blocks: ["BLADUS est une plateforme en ligne où des hôtes et des agences de voyages en Algérie proposent des logements, des expériences et des circuits guidés. Contact : [support@bladus.dz](mailto:support@bladus.dz)."],
      },
      {
        id: "role",
        title: "Ce que BLADUS fait et ne fait pas",
        blocks: [
          "BLADUS publie les offres, transmet les demandes et les messages, et aide en cas de problème. Le séjour, l'expérience ou le circuit est fourni par l'hôte ou l'agence. Le contrat correspondant lie le voyageur et cet hôte.",
          "Nous vérifions l'identité des hôtes et examinons les annonces avant leur publication. Cela réduit le risque mais ne garantit pas la qualité d'un séjour. BLADUS ne vend pas d'assurance.",
        ],
      },
      {
        id: "account",
        title: "Votre compte",
        blocks: [
          {
            list: [
              "Vous devez avoir au moins 18 ans.",
              "Les informations que vous donnez doivent être exactes et à jour.",
              "Gardez votre mot de passe secret. Vous répondez de l'usage de votre compte tant que vous ne nous avez pas signalé un abus.",
              "Une personne, un compte.",
            ],
          },
        ],
      },
      {
        id: "booking",
        title: "Réservations",
        blocks: [
          "Certaines offres sont confirmées immédiatement. Pour les autres, l'hôte dispose d'un temps limité pour répondre, normalement 24 heures, et une demande sans réponse expire sans frais. La réservation est conclue quand BLADUS l'affiche comme confirmée.",
          "Les dates, le prix, la politique d'annulation et le règlement affichés au moment de réserver sont ceux qui s'appliquent. Une modification ultérieure de l'annonce ne change pas votre réservation.",
        ],
      },
      {
        id: "payment",
        title: "Prix et paiement",
        blocks: [
          "Les prix sont en dinars algériens. Avant de réserver, vous voyez le montant complet : le prix de l'hôte, une éventuelle réduction, les frais de ménage s'il y en a, les taxes s'il y en a, et le total. BLADUS n'ajoute aucun frais pour les voyageurs.",
          "Le voyageur paie l'hôte directement, selon ce qui est convenu avec lui. BLADUS n'encaisse pas et ne détient pas cet argent, et ne demande jamais de numéro de carte. Les montants en euros sont indicatifs.",
        ],
      },
      {
        id: "cancellation",
        title: "Annulations et remboursements",
        blocks: ["Chaque offre suit une politique flexible, modérée ou stricte, affichée avant la réservation. Les règles complètes figurent dans la [Politique de remboursement](/refunds), qui fait partie de ces conditions."],
      },
      {
        id: "hosts",
        title: "Règles pour les hôtes",
        blocks: [
          {
            list: [
              "Vous devez avoir le droit de proposer le lieu ou l'activité, et détenir les autorisations, immatriculations et assurances exigées par la loi.",
              "Description, photos et prix doivent être exacts. Tout coût obligatoire doit figurer dans le prix ou les frais de ménage : demander un supplément à l'arrivée est interdit.",
              "Vous déclarez vos revenus et vos voyageurs aux autorités lorsque la loi l'exige.",
              "BLADUS prélève une commission sur les réservations confirmées, au taux affiché dans votre espace hôte. Elle est déduite du dépôt de votre portefeuille et n'est pas ajoutée au prix du voyageur.",
              "Si un remboursement est dû à un voyageur, vous le payez directement et dans les délais. Tant qu'un remboursement est en retard, vous ne pouvez pas accepter de nouvelles demandes.",
            ],
          },
        ],
      },
      {
        id: "respect",
        title: "Respect et égalité de traitement",
        blocks: [
          "Traitez chacun avec respect. Il est interdit de refuser une personne ou de la traiter différemment en raison de son origine, de sa couleur de peau, de son sexe, d'un handicap, de sa religion ou de ses opinions. La violence, le harcèlement, la fraude et les activités illégales sont également interdits.",
          "Ne copiez pas le site de façon automatisée, ne l'attaquez pas et ne l'utilisez pas pour envoyer des messages non sollicités.",
        ],
      },
      {
        id: "reviews",
        title: "Avis",
        blocks: [
          "Seul un voyageur ayant réservé sur BLADUS peut évaluer sa réservation, une fois, dans les 14 jours après le départ. Nous n'écrivons, n'achetons et ne récompensons aucun avis, et n'en retirons pas parce qu'il est négatif. Nous pouvons masquer un avis injurieux, illégal, révélant des données privées ou sans rapport avec le séjour.",
        ],
      },
      {
        id: "content",
        title: "Vos contenus",
        blocks: ["Vos textes et photos restent à vous. Vous autorisez BLADUS à les afficher sur la plateforme et à présenter votre offre. Ne publiez que des contenus que vous avez le droit d'utiliser."],
      },
      {
        id: "suspension",
        title: "Suspension et fermeture",
        blocks: ["Vous pouvez fermer votre compte à tout moment dans vos [paramètres](/settings). Nous pouvons suspendre une annonce ou un compte qui enfreint ces conditions ou la loi. Nous en donnons la raison, sauf si la loi ou la sécurité l'empêche, et vous pouvez contester en nous écrivant."],
      },
      {
        id: "liability",
        title: "Responsabilité",
        blocks: ["BLADUS répond de son propre service. L'hôte répond du séjour ou de l'activité, et chaque utilisateur de ses actes. Rien dans ces conditions ne limite les droits que la loi vous accorde en tant que consommateur, ni une responsabilité que la loi interdit d'exclure."],
      },
      {
        id: "law",
        title: "Droit applicable et litiges",
        blocks: ["Ces conditions sont soumises au droit algérien. Écrivez-nous d'abord : la plupart des problèmes se règlent ensemble. À défaut, les tribunaux algériens compétents tranchent."],
      },
      {
        id: "changes",
        title: "Modifications",
        blocks: ["Nous pouvons mettre à jour ces conditions. La date en haut indique la dernière version. Les réservations déjà conclues gardent les conditions en vigueur à ce moment-là."],
      },
    ],
  },
  refunds: {
    title: "Politique de remboursement",
    description: "Combien vous récupérez quand une réservation BLADUS est annulée, qui rembourse et quand.",
    intro: "Le montant remboursé dépend de la politique de l'offre et de la date d'annulation. Vous voyez le montant exact avant de confirmer une annulation.",
    sections: [
      {
        id: "who-pays",
        title: "Qui rembourse",
        blocks: ["Vous payez l'hôte directement, c'est donc aussi l'hôte qui vous rembourse directement. BLADUS calcule le montant, l'enregistre et suit le remboursement, mais ne détient pas l'argent. Si vous n'avez pas encore payé l'hôte, il n'y a rien à rembourser."],
      },
      {
        id: "guest",
        title: "Si le voyageur annule",
        blocks: [
          {
            table: {
              head: ["Politique", "Remboursé à 100 %", "Remboursé à 50 %", "Aucun remboursement"],
              rows: [
                ["Flexible", "Jusqu'à 1 jour avant l'arrivée", "Le jour de l'arrivée, avant l'heure d'arrivée", "Après l'heure d'arrivée"],
                ["Modérée", "Jusqu'à 5 jours avant", "De 4 jours à 1 jour avant", "Le jour de l'arrivée"],
                ["Stricte", "Jusqu'à 14 jours avant", "De 13 à 7 jours avant", "Dans les 6 derniers jours"],
              ],
            },
          },
          "Le pourcentage s'applique au prix du séjour, de l'expérience ou du circuit. Les jours sont des jours calendaires en Algérie. Pour les circuits et expériences, le jour du départ compte comme jour d'arrivée.",
          "Les frais de ménage et les taxes éventuelles sont toujours remboursés en entier si vous annulez avant l'heure d'arrivée.",
          "Vous annulez depuis [vos voyages](/trips). Après l'heure d'arrivée, écrivez à [support@bladus.dz](mailto:support@bladus.dz).",
        ],
      },
      {
        id: "host",
        title: "Si l'hôte annule",
        blocks: ["Vous récupérez tout ce que vous avez payé, quelle que soit la politique. Une demande refusée ou expirée ne vous coûte rien."],
      },
      {
        id: "problem",
        title: "Si le séjour n'est pas conforme",
        blocks: ["Prévenez tout de suite l'hôte par message, puis ouvrez un litige depuis [vos voyages](/trips), au plus tard 14 jours après le départ. Ajoutez des photos si possible. Notre équipe entend les deux parties et peut décider un remboursement total, partiel ou aucun remboursement."],
      },
      {
        id: "deadline",
        title: "Quand êtes-vous remboursé",
        blocks: [
          "L'hôte a 7 jours à partir de l'annulation pour vous rembourser. Vous confirmez ensuite dans vos voyages que l'argent est arrivé, ou vous nous dites qu'il ne l'est pas.",
          "Tant qu'un remboursement est en retard, l'hôte ne peut pas accepter de nouvelles demandes et notre équipe est informée.",
        ],
      },
      {
        id: "commission",
        title: "Pour les hôtes : la commission",
        blocks: ["Quand un voyageur annule, une partie de la commission vous est rendue, en fonction du remboursement. Quand vous annulez, toute la commission vous est rendue. Pour l'argent non utilisé de votre portefeuille d'hôte, écrivez au support."],
      },
    ],
  },
  cookies: {
    title: "Politique relative aux cookies",
    description: "Les cookies et le stockage du navigateur utilisés par BLADUS, et comment changer votre choix.",
    intro: "Les cookies sont de petits fichiers qu'un site garde dans votre navigateur. BLADUS en utilise peu, et aucun pour la publicité ou pour vous suivre sur d'autres sites.",
    sections: [
      {
        id: "necessary",
        title: "Nécessaires : toujours actifs",
        blocks: [
          "Le site ne peut pas fonctionner sans eux, ou ils retiennent un choix que vous avez fait vous-même.",
          {
            table: {
              head: ["Nom", "Rôle", "Durée"],
              rows: [
                ["bladus_api_token, darna_session", "Vous garder connecté", "30 jours, ou jusqu'à la fermeture du navigateur si vous décochez « Rester connecté »"],
                ["Cookies de vérification en deux étapes et de connexion Google", "Protéger une connexion en cours", "Quelques minutes"],
                ["NEXT_LOCALE", "Retient votre langue", "Jusqu'à la fermeture du navigateur"],
                ["darna_mode", "Retient la vue voyageur ou hôte", "1 an"],
                ["bladus_consent", "Retient votre choix sur les cookies", "6 mois"],
                ["Choix d'affichage dans le stockage du navigateur", "Affichage du prix total, animations réduites", "Jusqu'à ce que vous les supprimiez"],
              ],
            },
          },
        ],
      },
      {
        id: "measurement",
        title: "Mesure des performances : seulement si vous acceptez",
        blocks: ["Si vous acceptez, votre navigateur nous envoie les temps de chargement, le type de page et le type de connexion. Cela nous sert à rendre le site plus rapide. Ces mesures vont uniquement à BLADUS et à l'hébergeur du site, ne contiennent ni nom ni compte, et ne déposent aucun cookie. Si vous refusez, rien n'est envoyé et le site fonctionne de la même façon."],
      },
      {
        id: "third-parties",
        title: "Autres services",
        blocks: ["Les cartes chargent leurs images depuis OpenFreeMap, qui reçoit votre adresse IP quand vous ouvrez une carte. Si vous choisissez la connexion avec Google, vous passez par une page de Google qui utilise ses propres cookies."],
      },
      {
        id: "choice",
        title: "Changer votre choix",
        blocks: ["Utilisez le bouton de cette page ou le lien « Paramètres des cookies » en bas du site. Vous pouvez aussi supprimer les cookies dans votre navigateur : vous serez alors déconnecté."],
      },
    ],
  },
};

export default content;
