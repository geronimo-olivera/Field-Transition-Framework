import { LightningElement, api, wire } from 'lwc';
import { refreshApex } from '@salesforce/apex';
import { getRecord } from 'lightning/uiRecordApi';
import { registerRefreshHandler, unregisterRefreshHandler } from 'lightning/refresh';
import getPendingRequirements from '@salesforce/apex/FieldTransitionRequirementController.getPendingRequirements';
import checklistTitle from '@salesforce/label/c.Field_Transition_Checklist_Title';
import emptyStateMessage from '@salesforce/label/c.Field_Transition_Checklist_Empty_State';
import refresh from '@salesforce/label/c.Field_Transition_Checklist_Refresh';
import loading from '@salesforce/label/c.Field_Transition_Checklist_Loading';
import genericError from '@salesforce/label/c.Field_Transition_Checklist_Error';
import met from '@salesforce/label/c.Field_Transition_Checklist_Met';
import notMet from '@salesforce/label/c.Field_Transition_Checklist_Not_Met';
import notApplicable from '@salesforce/label/c.Field_Transition_Checklist_Not_Applicable';
import ready from '@salesforce/label/c.Field_Transition_Checklist_Ready';
import pending from '@salesforce/label/c.Field_Transition_Checklist_Pending';
import noRequirements from '@salesforce/label/c.Field_Transition_Checklist_No_Requirements';
import progress from '@salesforce/label/c.Field_Transition_Checklist_Progress';

export default class FieldTransitionChecklist extends LightningElement {
    @api recordId;
    @api objectApiName;

    label = {
        checklistTitle,
        emptyStateMessage,
        refresh,
        loading,
        genericError,
        met,
        notMet,
        notApplicable,
        ready,
        pending,
        noRequirements,
        progress
    };

    groups = [];
    error;
    isLoading = true;
    wiredResult;
    lastModified;
    refreshHandlerId;

    // Saving a related record (a child the conditions look at) doesn't change this record, so the record watch
    // below can't catch it. Also reload when the page asks its components to refresh (for example after a
    // standard action saves a related record) and when the user comes back to the browser tab.
    connectedCallback() {
        // The page expects a promise that resolves to true once the refresh is done.
        this.refreshHandlerId = registerRefreshHandler(this, () => this.handleRefresh().then(() => true));
        this.visibilityListener = () => {
            if (document.visibilityState === 'visible' && this.wiredResult) {
                this.handleRefresh();
            }
        };
        document.addEventListener('visibilitychange', this.visibilityListener);
    }

    disconnectedCallback() {
        unregisterRefreshHandler(this.refreshHandlerId);
        document.removeEventListener('visibilitychange', this.visibilityListener);
    }

    get recordFields() {
        return this.objectApiName ? [this.objectApiName + '.LastModifiedDate'] : [];
    }

    // Reload the checklist whenever the record itself is saved, so it never shows a stale state after an edit.
    @wire(getRecord, { recordId: '$recordId', optionalFields: '$recordFields' })
    wiredRecord({ data }) {
        if (!data) {
            return;
        }
        const modified = data.lastModifiedDate || (data.fields && data.fields.LastModifiedDate && data.fields.LastModifiedDate.value);
        if (this.lastModified && modified !== this.lastModified && this.wiredResult) {
            this.handleRefresh();
        }
        this.lastModified = modified;
    }

    @wire(getPendingRequirements, { recordId: '$recordId' })
    wiredRequirements(result) {
        this.wiredResult = result;
        if (result.data) {
            this.groups = result.data.map((group) => this.decorateGroup(group));
            this.error = undefined;
            this.isLoading = false;
        } else if (result.error) {
            this.error = this.extractErrorMessage(result.error);
            this.groups = [];
            this.isLoading = false;
        }
    }

    get hasGroups() {
        return this.groups.length > 0;
    }

    get showEmptyState() {
        return !this.isLoading && !this.error && !this.hasGroups;
    }

    handleRefresh() {
        if (!this.wiredResult) {
            return Promise.resolve();
        }
        this.isLoading = true;
        return refreshApex(this.wiredResult).finally(() => {
            this.isLoading = false;
        });
    }

    decorateGroup(group) {
        return {
            ...group,
            key: group.fieldApiName,
            transitions: group.transitions.map((transition, index) => this.decorateTransition(transition, index))
        };
    }

    // Two rules can configure the same from/to pair, so the position keeps each key unique.
    decorateTransition(transition, index) {
        const key = index + ':' + transition.fromValue + '->' + transition.toValue;
        const conditions = transition.conditions.map((condition, conditionIndex) => this.decorateCondition(condition, key + '-' + conditionIndex));
        // A condition that doesn't apply yet has nothing to check, so it doesn't count towards the progress.
        const counted = conditions.filter((condition) => !condition.isNotApplicable);
        const metCount = counted.filter((condition) => condition.satisfied).length;
        let summary;
        if (conditions.length === 0) {
            summary = this.label.noRequirements;
        } else if (counted.length > 0) {
            summary = this.format(this.label.progress, metCount, counted.length);
        }
        return {
            ...transition,
            key,
            summary,
            statusIcon: transition.allSatisfied ? 'utility:success' : 'utility:warning',
            statusVariant: transition.allSatisfied ? 'success' : 'warning',
            statusText: transition.allSatisfied ? this.label.ready : this.label.pending,
            conditions
        };
    }

    decorateCondition(condition, key) {
        // Older servers don't send applicable, so a missing value counts as applying.
        const isNotApplicable = condition.satisfied && condition.applicable === false;
        let statusIcon = condition.satisfied ? 'utility:success' : 'utility:close';
        let statusVariant = condition.satisfied ? 'success' : 'error';
        let statusText = condition.satisfied ? this.label.met : this.label.notMet;
        if (isNotApplicable) {
            statusIcon = 'utility:dash';
            statusVariant = '';
            statusText = this.label.notApplicable;
        }
        return {
            ...condition,
            key,
            isNotApplicable,
            statusIcon,
            statusVariant,
            statusText,
            labelClass: isNotApplicable ? 'slds-text-color_weak' : ''
        };
    }

    format(template, ...values) {
        return values.reduce((text, value, position) => text.replace('{' + position + '}', value), template);
    }

    extractErrorMessage(error) {
        if (error && error.body && error.body.message) {
            return error.body.message;
        }
        return this.label.genericError;
    }
}
