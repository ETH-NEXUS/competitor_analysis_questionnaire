from uuid import uuid4

from django.core.exceptions import ValidationError
from django.db import models

from .questionnaire import QUESTION_COLUMNS


def response_answer_field(label):
    # NULL means not asked; an empty string means asked but left unanswered.
    return models.TextField(label, null=True, blank=True)


class QuestionnaireDraft(models.Model):
    """A shared work in progress, accessible only with its private capability token."""

    token_hash = models.CharField(max_length=64, unique=True, editable=False)
    submission_id = models.UUIDField(default=uuid4, unique=True, editable=False)
    data = models.JSONField(default=dict)
    revision = models.PositiveIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    expires_at = models.DateTimeField()
    submitted_at = models.DateTimeField(null=True, blank=True)
    response = models.ForeignKey("QuestionnaireResponse", null=True, blank=True, on_delete=models.SET_NULL)


class Author(models.Model):
    name = models.CharField(max_length=50)
    date_of_birth = models.DateField()
    date_of_death = models.DateField(null=True, blank=True)

    def __str__(self):
        return self.name


class Book(models.Model):
    title = models.CharField(max_length=100)
    author = models.ForeignKey(Author, on_delete=models.PROTECT, null=True)

    class Meta:
        ordering = ["id"]

    def __str__(self):
        return self.title


class QuestionnaireResponse(models.Model):
    submission_id = models.UUIDField(unique=True, null=True, editable=False)
    imported_pdf = models.BinaryField(null=True, editable=False)
    imported_pdf_name = models.CharField(max_length=255, blank=True, editable=False)
    imported_pdf_sha256 = models.CharField(max_length=64, unique=True, null=True, editable=False)
    respondent_name = models.CharField(max_length=200, blank=True)
    respondent_email = models.EmailField(db_index=True)
    provider_name = models.CharField("Company", max_length=200, db_index=True)
    solution_name = models.CharField(max_length=200, db_index=True)
    hospital_wide_cis = models.BooleanField(
        "A. Hospital-wide clinical information system", default=False
    )
    patient_administration = models.BooleanField(
        "Legacy patient administration / hospital management", default=False
    )
    specialized_clinical = models.BooleanField(
        "B. Specialized clinical solution / modules", default=False
    )
    data_interoperability = models.BooleanField(
        "C. Data / interoperability solution", default=False
    )
    patient_facing = models.BooleanField("D. Patient-facing solution", default=False)
    questionnaire_version = models.PositiveSmallIntegerField(default=14, editable=False)
    answer_data = models.JSONField(default=dict, blank=True, editable=False)
    api_access = response_answer_field("1.1 API access")
    api_types = response_answer_field("1.1 Documented API types")
    third_party_integration = response_answer_field("1.1 Third-party application integration")
    developer_independence = response_answer_field("1.1 Independent integration development")
    developer_resources = response_answer_field("1.1 Developer resources")
    app_integration_standards = response_answer_field("1.1 Application integration standards")
    interoperability_standards = response_answer_field("1.1 Interoperability standards")
    deployment_models = response_answer_field("1.1 Deployment models")
    interoperability_testing = response_answer_field("1.1 Swiss interoperability testing")
    external_integration = response_answer_field("1.2 External integration support")
    clinical_data_management = response_answer_field("1.2 Clinical information management")
    data_retention = response_answer_field("1.2 Patient information retained")
    structured_information_types = response_answer_field("1.2 Structured clinical information types")
    data_structure = response_answer_field("1.2 Clinical data structure")
    clinical_terminologies = response_answer_field("1.2 Clinical terminologies and coding")
    clinical_data_models = response_answer_field("1.2 Clinical data models")
    clinical_coding = response_answer_field("1.2 Clinical coding standards")
    document_archive = response_answer_field("1.2 Long-term document and image storage")
    record_export = response_answer_field("1.2 Complete clinical record export")
    record_export_details = response_answer_field("1.2 Export limitations and dependencies")
    security_capabilities = response_answer_field("1.2 Security capabilities")
    certifications = response_answer_field("1.3 Certifications and conformity")
    certification_details = response_answer_field("1.3 Certificate scope and validity")
    swiss_data_residency = response_answer_field("1.2 Switzerland-only data storage")
    roadmap_involvement = response_answer_field("1.3 Customer roadmap involvement")
    configuration_options = response_answer_field("1.3 Customer-specific configuration")
    exit_provisions = response_answer_field("1.3 Exit and transition provisions")
    content_rights = response_answer_field("1.3 Configuration and content rights")
    third_party_approval = response_answer_field("1.3 Third-party application approval")
    pricing_model = response_answer_field("1.4 Licence / subscription pricing")
    cost_components = response_answer_field("1.4 Included and additional costs")
    contract_term = response_answer_field("1.4 Initial contract term")
    exit_costs = response_answer_field("1.4 Termination and switching costs")
    reporting_methods = response_answer_field("1.5 Reporting and analysis access")
    reporting_access = response_answer_field("1.5 Reporting and analysis access")
    research_capabilities = response_answer_field("1.5 Research capabilities")
    secondary_use_governance = response_answer_field("1.5 Secondary-use governance")
    clinical_capabilities = response_answer_field("2.1 Clinical functional areas")
    clinical_specialties = response_answer_field("2.1 Clinical specialties")
    documentation_methods = response_answer_field("2.1 Documentation burden reduction")
    documentation_support = response_answer_field("2.1 Documentation burden reduction")
    data_capabilities = response_answer_field("2.1 Data / interoperability capabilities")
    data_exchange_handling = response_answer_field("2.6 Exchanged data handling")
    architecture_role = response_answer_field("2.1 Role in hospital IT architecture")
    data_independence = response_answer_field("2.1 Data solution independent of CIS")
    patient_functions = response_answer_field("2.1 Patient-facing functions")
    patient_languages = response_answer_field("2.1 Patient-facing languages")
    aggregation_methods = response_answer_field("2.1 Multi-system patient information")
    patient_aggregation = response_answer_field("2.1 Multi-system patient information")
    patient_write_back = response_answer_field(
        "2.1 Patient information written back to clinical systems"
    )
    patient_independence = response_answer_field("2.1 Patient solution independent of CIS")
    patient_exchange = response_answer_field("2.7 Patient solution data exchange")
    implementation_involvement = response_answer_field("2.3 Implementation involvement")
    implementation_parties = response_answer_field("2.3 Implementation parties")
    rollout_approaches = response_answer_field("2.3 Rollout approaches")
    migration_approach = response_answer_field("2.3 Migration approach")
    go_live_services = response_answer_field("2.3 Change management and go-live services")
    integration_requirements = response_answer_field("2.3 Integration requirements")
    submitted_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-submitted_at", "-pk"]

    def __str__(self):
        return f"{self.respondent_email} — {self.provider_name} / {self.solution_name}"

    def clean(self):
        super().clean()
        if not any(
            (
                self.hospital_wide_cis,
                self.patient_administration,
                self.specialized_clinical,
                self.data_interoperability,
                self.patient_facing,
            )
        ):
            raise ValidationError("Select at least one solution category.")
        if all(getattr(self, field) is None for field, _label in QUESTION_COLUMNS.values()):
            raise ValidationError("Provide questionnaire answers.")


class OtherAnswerGrouping(models.Model):
    question_id = models.CharField(max_length=100)
    normalized_answer = models.CharField(max_length=2000)
    group_label = models.CharField(max_length=200)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["question_id", "normalized_answer"], name="unique_other_answer_grouping"
            )
        ]

    def __str__(self):
        return f"{self.question_id}: {self.normalized_answer} → {self.group_label}"


class QuestionNote(models.Model):
    """Analyst note for one question; never changes vendor answers."""

    question_id = models.CharField(max_length=100, unique=True)
    text = models.TextField(blank=True)
    updated_by = models.CharField(max_length=150, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Note on {self.question_id}"


class VendorInvitation(models.Model):
    CATEGORY_CHOICES = [
        ("cis", "Hospital-wide CIS / EHR"),
        ("platform", "Clinical data platform / interoperability"),
        ("patient", "Patient-facing / patient engagement"),
        ("documentation", "Clinical documentation / Ambient AI"),
        ("specialty", "Specialty modules / software"),
    ]
    provider_name = models.CharField(max_length=200, unique=True)
    category = models.CharField(max_length=20, choices=CATEGORY_CHOICES, blank=True)
    submission_match_name = models.CharField(
        max_length=200, blank=True,
        help_text="Use this when the vendor submits under a different organization name.",
    )
    invitation_sent = models.BooleanField(default=False)
    contact_email = models.EmailField(blank=True)
    invitation_sent_by = models.CharField(max_length=200, blank=True)
    invitation_sent_at = models.DateTimeField(null=True, blank=True)
    reminder_sent = models.BooleanField(default=False)
    declined = models.BooleanField(
        default=False,
        help_text="Mark this only when the vendor explicitly declined.",
    )
    notes = models.TextField(blank=True)

    class Meta:
        ordering = ["provider_name"]
        verbose_name = "Vendor outreach"
        verbose_name_plural = "Vendor outreach"

    def __str__(self):
        return self.provider_name

    def clean(self):
        from django.core.exceptions import ValidationError

        super().clean()
        if self.invitation_sent and not self.invitation_sent_by and (not self.pk or not type(self).objects.filter(pk=self.pk, invitation_sent=True).exists()):
            raise ValidationError({"invitation_sent_by": "Enter who sent the invitation."})
        own_names = {
            " ".join(name.split()).casefold()
            for name in (self.provider_name, self.submission_match_name)
            if name and name.strip()
        }
        if self.pk:
            own_names.update(" ".join(link.organization_name.split()).casefold() for link in self.questionnaire_links.all())
        for other in type(self).objects.exclude(pk=self.pk).prefetch_related("questionnaire_links"):
            other_names = {
                " ".join(name.split()).casefold()
                for name in (other.provider_name, other.submission_match_name)
                if name and name.strip()
            }
            other_names.update(" ".join(link.organization_name.split()).casefold() for link in other.questionnaire_links.all())
            if own_names & other_names:
                raise ValidationError("This vendor or questionnaire name is already linked to another row.")


class VendorQuestionnaireLink(models.Model):
    """An administrator's organization-name match, shared by all its responses."""

    vendor = models.ForeignKey(VendorInvitation, on_delete=models.CASCADE, related_name="questionnaire_links")
    organization_name = models.CharField(max_length=200)
    normalized_name = models.CharField(max_length=200, unique=True)
