"""
Catalogue of notification kinds: templates in en, fr and ar, criticality and defaults.

BR-NTF-01: every booking state change, verification decision, review
publication and wallet going below 0 creates an in-app notification.
BR-NTF-02 and BR-PRV-03: critical kinds also go by email or SMS and their
email and SMS switches cannot be turned off.

Templates use ``{name}`` placeholders filled from ``Notification.params``;
a missing value renders as an empty string, never as an error.
Add a kind here before calling ``notify`` with it.
"""

import string
from dataclasses import dataclass, field

LOCALES = ("en", "fr", "ar")


@dataclass(frozen=True)
class Kind:
    """One notification kind: templates per locale, criticality and default channel switches."""

    title: dict
    body: dict
    critical: bool = False
    staff_only: bool = False
    defaults: dict = field(default_factory=lambda: {"email": True, "sms": False, "push": True})


def _k(title_en, title_fr, title_ar, body_en, body_fr, body_ar, *, critical=False, sms=False, email=True,
       staff_only=False) -> Kind:
    """Short constructor for the table below."""
    return Kind(
        title={"en": title_en, "fr": title_fr, "ar": title_ar},
        body={"en": body_en, "fr": body_fr, "ar": body_ar},
        critical=critical,
        staff_only=staff_only,
        defaults={"email": email or critical, "sms": sms or critical, "push": True},
    )


KINDS: dict[str, Kind] = {
    # Bookings (BR-NTF-01, BR-NTF-02: confirmed, declined, expired, cancelled are critical).
    # Each side gets its own wording: ``booking.request_sent`` goes to the guest,
    # ``booking.requested`` and ``booking.received`` to the host team.
    "booking.request_sent": _k(
        "Request sent", "Demande envoyée", "تم إرسال الطلب",
        "Your request {reference} for {title} was sent. It is waiting for the host; we will tell you as soon as they answer.",
        "Votre demande {reference} pour {title} a bien été envoyée. Elle attend la réponse de l'hôte ; nous vous prévenons dès qu'il répond.",
        "تم إرسال طلبك {reference} لحجز {title}. الطلب بانتظار رد المضيف، وسنُعلمك فور رده.",
    ),
    "booking.requested": _k(
        "A guest is waiting for your answer", "Un voyageur attend votre réponse", "ضيف ينتظر ردك",
        "{guest_name} asks to book {title} ({reference}). Accept or decline the request before it expires.",
        "{guest_name} souhaite réserver {title} ({reference}). Acceptez ou refusez la demande avant son expiration.",
        "{guest_name} يطلب حجز {title} ({reference}). اقبل الطلب أو ارفضه قبل انتهاء صلاحيته.",
    ),
    "booking.received": _k(
        "New booking", "Nouvelle réservation", "حجز جديد",
        "{guest_name} booked {title} ({reference}).", "{guest_name} a réservé {title} ({reference}).",
        "حجز {guest_name} {title} ({reference}).",
    ),
    "booking.confirmed": _k(
        "Booking confirmed", "Réservation confirmée", "تم تأكيد الحجز",
        "Your booking {reference} for {title} is confirmed.", "Votre réservation {reference} pour {title} est confirmée.",
        "تم تأكيد حجزك {reference} في {title}.", critical=True,
    ),
    "booking.declined": _k(
        "Booking declined", "Réservation refusée", "تم رفض الحجز",
        "The host declined your request {reference}.", "L'hôte a refusé votre demande {reference}.",
        "رفض المضيف طلبك {reference}.", critical=True,
    ),
    "booking.expired": _k(
        "Request expired", "Demande expirée", "انتهت صلاحية الطلب",
        "Your request {reference} expired without an answer.", "Votre demande {reference} a expiré sans réponse.",
        "انتهت صلاحية طلبك {reference} دون رد.", critical=True,
    ),
    "booking.cancelled": _k(
        "Booking cancelled", "Réservation annulée", "تم إلغاء الحجز",
        "Booking {reference} was cancelled.", "La réservation {reference} a été annulée.", "تم إلغاء الحجز {reference}.",
        critical=True,
    ),
    "booking.completed": _k(
        "How was your stay?", "Comment s'est passé votre séjour ?", "كيف كانت إقامتك؟",
        "You can review {title} for 14 days.", "Vous pouvez évaluer {title} pendant 14 jours.",
        "يمكنك تقييم {title} خلال 14 يوما.",
    ),
    # Refunds (BR-CAN-06, BR-CAN-07)
    "refund.opened": _k(
        "Refund owed", "Remboursement dû", "استرداد مستحق",
        "A refund of {amount} is owed for {reference}.", "Un remboursement de {amount} est dû pour {reference}.",
        "استرداد بقيمة {amount} مستحق للحجز {reference}.",
    ),
    "refund.overdue": _k(
        "Refund overdue", "Remboursement en retard", "استرداد متأخر",
        "The refund for {reference} is overdue.", "Le remboursement de {reference} est en retard.",
        "استرداد الحجز {reference} متأخر.",
    ),
    "refund.settled": _k(
        "Refund settled", "Remboursement réglé", "تمت تسوية الاسترداد",
        "The refund for {reference} is settled.", "Le remboursement de {reference} est réglé.",
        "تمت تسوية استرداد الحجز {reference}.",
    ),
    # Reviews (BR-REV-02, BR-NTF-01)
    "review.received": _k(
        "New review", "Nouvel avis", "تقييم جديد",
        "Your host reviewed your stay {reference}. You can read it once you have left your review, or after 14 days.",
        "Votre hôte a donné son avis sur votre séjour {reference}. Vous pourrez le lire après avoir laissé le vôtre, ou après 14 jours.",
        "قيّم مضيفك إقامتك {reference}. يمكنك قراءة التقييم بعد إرسال تقييمك، أو بعد 14 يوما.",
    ),
    "review.published": _k(
        "Review published", "Avis publié", "تم نشر التقييم",
        "You received a review for {reference}. It is now public.",
        "Vous avez reçu un avis pour {reference}. Il est maintenant public.",
        "تلقيت تقييما عن {reference}. أصبح الآن علنيا.",
    ),
    # Messages (MSG-01)
    "message.received": _k(
        "New message", "Nouveau message", "رسالة جديدة",
        "{sender_name} sent you a message about {title}.", "{sender_name} vous a envoyé un message à propos de {title}.",
        "أرسل لك {sender_name} رسالة بخصوص {title}.", email=False,
    ),
    "message.support": _k(
        "Message from BLADUS", "Message de BLADUS", "رسالة من BLADUS",
        "The BLADUS team sent you a message.", "L'équipe BLADUS vous a envoyé un message.",
        "أرسل لك فريق BLADUS رسالة.", email=False,
    ),
    # Written by an admin, shown as typed in every language (in-app only)
    "announcement": _k("{title}", "{title}", "{title}", "{body}", "{body}", "{body}", email=False),
    # A user reported a host from its public profile: active admins, in the panel only
    "host.reported": _k(
        "Host reported: {host_name}", "Hôte signalé : {host_name}", "بلاغ عن مضيف: {host_name}",
        "{reporter_name} sent a report. Reason: {reason_en}.\n{note}",
        "{reporter_name} a envoyé un signalement. Motif : {reason_fr}.\n{note}",
        "أرسل {reporter_name} بلاغا. السبب: {reason_ar}.\n{note}", email=False, staff_only=True,
    ),
    # Host verification and listings (BR-HST-02, BR-LST-02)
    "verification.approved": _k(
        "Host account approved", "Compte hôte approuvé", "تمت الموافقة على حساب المضيف",
        "You can now publish your offers.", "Vous pouvez maintenant publier vos offres.", "يمكنك الآن نشر عروضك.",
        critical=True,
    ),
    "verification.changes_requested": _k(
        "Changes requested", "Modifications demandées", "مطلوب تعديلات",
        "Please update your host file: {reason}", "Merci de compléter votre dossier hôte : {reason}",
        "يرجى تحديث ملف المضيف: {reason}", critical=True,
    ),
    "verification.rejected": _k(
        "Host account rejected", "Compte hôte refusé", "تم رفض حساب المضيف",
        "Your host application was rejected: {reason}", "Votre demande d'hôte a été refusée : {reason}",
        "تم رفض طلبك كمضيف: {reason}", critical=True,
    ),
    "listing.published": _k(
        "Listing published", "Annonce publiée", "تم نشر الإعلان",
        "{title} is now visible to guests.", "{title} est maintenant visible.", "{title} أصبح مرئيا للضيوف.",
    ),
    "listing.changes_requested": _k(
        "Listing needs changes", "Annonce à corriger", "الإعلان يحتاج تعديلات",
        "{title}: {reason}", "{title} : {reason}", "{title}: {reason}",
    ),
    "listing.rejected": _k(
        "Listing rejected", "Annonce refusée", "تم رفض الإعلان",
        "{title}: {reason}", "{title} : {reason}", "{title}: {reason}", critical=True,
    ),
    # Wallet (BR-PAY-10, BR-NTF-01)
    "wallet.below_zero": _k(
        "Wallet below zero", "Portefeuille négatif", "الرصيد سالب",
        "Your commission wallet is at {balance}. Top it up to keep receiving bookings.",
        "Votre portefeuille de commission est à {balance}. Rechargez-le pour continuer à recevoir des réservations.",
        "رصيد العمولة لديك {balance}. اشحنه لمواصلة تلقي الحجوزات.", sms=True,
    ),
    "wallet.topup_posted": _k(
        "Top-up received", "Recharge reçue", "تم استلام الشحن",
        "{amount} was added to your wallet.", "{amount} a été ajouté à votre portefeuille.", "تمت إضافة {amount} إلى رصيدك.",
    ),
}


class _Blank(dict):
    """Mapping that renders unknown placeholders as an empty string."""

    def __missing__(self, key):
        """Missing parameter: render nothing instead of failing."""
        return ""


def render(kind: str, params: dict | None, locale: str) -> tuple[str, str]:
    """
    Localized ``(title, body)`` of a notification.

    Unknown locale falls back to French (the default user locale), unknown
    kind falls back to the kind name, so an old row never breaks the list.
    """
    entry = KINDS.get(kind)
    if entry is None:
        return kind, ""
    locale = locale if locale in LOCALES else "fr"
    values = _Blank({key: "" if value is None else value for key, value in (params or {}).items()})
    formatter = string.Formatter()
    return formatter.vformat(entry.title[locale], (), values), formatter.vformat(entry.body[locale], (), values)
