import { LightningElement, api, wire } from 'lwc';
import { refreshApex } from '@salesforce/apex';
import { getRecord } from 'lightning/uiRecordApi';
import { registerRefreshHandler, unregisterRefreshHandler } from 'lightning/refresh';
import getPendingRequirements from '@salesforce/apex/FieldTransitionRequirementController.getPendingRequirements';
import checklistTitle from '@salesforce/label/c.Field_Transition_Checklist_Title';
import emptyStateMessage from '@salesforce/label/c.Field_Transition_Checklist_Empty_State';

export default class FieldTransitionChecklist extends LightningElement {
    @api recordId;
    @api objectApiName;

    label = {
        checklistTitle,
        emptyStateMessage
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
        return {
            ...transition,
            key,
            statusIcon: transition.allSatisfied ? 'utility:success' : 'utility:warning',
            statusVariant: transition.allSatisfied ? 'success' : 'warning',
            conditions: transition.conditions.map((condition, conditionIndex) => ({
                ...condition,
                key: key + '-' + conditionIndex,
                statusIcon: condition.satisfied ? 'utility:success' : 'utility:close',
                statusVariant: condition.satisfied ? 'success' : 'error'
            }))
        };
    }

    extractErrorMessage(error) {
        if (error && error.body && error.body.message) {
            return error.body.message;
        }
        return 'An unexpected error occurred while loading the checklist.';
    }
}
