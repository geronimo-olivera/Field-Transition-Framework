import { createElement } from 'lwc';
import FieldTransitionChecklist from 'c/fieldTransitionChecklist';
import getPendingRequirements from '@salesforce/apex/FieldTransitionRequirementController.getPendingRequirements';
import { getRecord } from 'lightning/uiRecordApi';
import { refreshApex } from '@salesforce/apex';
import { registerRefreshHandler, unregisterRefreshHandler } from 'lightning/refresh';

jest.mock(
    '@salesforce/apex/FieldTransitionRequirementController.getPendingRequirements',
    () => {
        const { createApexTestWireAdapter } = require('@salesforce/sfdx-lwc-jest');
        return { default: createApexTestWireAdapter(jest.fn()) };
    },
    { virtual: true }
);

jest.mock(
    '@salesforce/apex',
    () => ({ refreshApex: jest.fn(() => Promise.resolve()) }),
    { virtual: true }
);

jest.mock('@salesforce/label/c.Field_Transition_Checklist_Progress', () => ({ default: '{0} of {1} met' }), { virtual: true });

const GROUPS = [
    {
        fieldApiName: 'StageName',
        fieldLabel: 'Stage',
        currentValue: 'Prospecting',
        transitions: [
            {
                fromValue: 'Any',
                toValue: 'Closed Lost',
                allSatisfied: false,
                conditions: [
                    { label: 'A reason', conditionType: 'Parent Field Criteria', satisfied: false },
                    { label: 'An amount', conditionType: 'Parent Field Criteria', satisfied: true }
                ]
            },
            {
                fromValue: 'Any',
                toValue: 'Closed Lost',
                allSatisfied: true,
                conditions: [{ label: 'A reason', conditionType: 'Parent Field Criteria', satisfied: true }]
            }
        ]
    }
];

function createComponent() {
    const element = createElement('c-field-transition-checklist', { is: FieldTransitionChecklist });
    element.recordId = '006000000000001AAA';
    element.objectApiName = 'Opportunity';
    document.body.appendChild(element);
    return element;
}

function flush() {
    return Promise.resolve().then(() => Promise.resolve());
}

describe('c-field-transition-checklist', () => {
    afterEach(() => {
        while (document.body.firstChild) {
            document.body.removeChild(document.body.firstChild);
        }
        jest.clearAllMocks();
    });

    it('shows each transition and condition with its status', async () => {
        const element = createComponent();
        getPendingRequirements.emit(GROUPS);
        await flush();

        const heading = element.shadowRoot.querySelector('h3');
        expect(heading.textContent).toContain('Stage');
        const boxes = element.shadowRoot.querySelectorAll('.slds-box');
        expect(boxes.length).toBe(2);
        const items = element.shadowRoot.querySelectorAll('li');
        expect(items.length).toBe(3);
        const icons = Array.from(items).map((li) => li.querySelector('lightning-icon').iconName);
        expect(icons).toEqual(['utility:close', 'utility:success', 'utility:success']);
        expect(element.shadowRoot.querySelector('lightning-spinner')).toBeNull();
    });

    it('gives two rules to the same value their own keys', async () => {
        const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
        const element = createComponent();
        getPendingRequirements.emit(GROUPS);
        await flush();
        // Two "Any -> Closed Lost" rules render as two boxes: duplicate keys would drop or merge them.
        expect(element.shadowRoot.querySelectorAll('.slds-box').length).toBe(2);
        const duplicateKeyErrors = consoleError.mock.calls.filter((call) => String(call[0]).includes('Duplicated "key"'));
        expect(duplicateKeyErrors).toEqual([]);
        consoleError.mockRestore();
    });

    it('shows the empty state when no rule applies', async () => {
        const element = createComponent();
        getPendingRequirements.emit([]);
        await flush();
        expect(element.shadowRoot.querySelector('p.slds-text-color_weak')).not.toBeNull();
    });

    it('shows the server error message', async () => {
        const element = createComponent();
        getPendingRequirements.error({ message: 'No access to the Apex class' });
        await flush();
        const error = element.shadowRoot.querySelector('.slds-text-color_error');
        expect(error.textContent).toContain('No access to the Apex class');
    });

    it('falls back to a generic message for an unexpected error', async () => {
        const element = createComponent();
        getPendingRequirements.error({ details: 'no message' });
        await flush();
        const error = element.shadowRoot.querySelector('.slds-text-color_error');
        expect(error.textContent).toBe('c.Field_Transition_Checklist_Error');
    });

    it('refreshes when the Refresh button is clicked', async () => {
        const element = createComponent();
        getPendingRequirements.emit(GROUPS);
        await flush();
        element.shadowRoot.querySelector('lightning-button').click();
        await flush();
        expect(refreshApex).toHaveBeenCalledTimes(1);
    });

    it('refreshes when the page asks its components to refresh', async () => {
        createComponent();
        getPendingRequirements.emit(GROUPS);
        await flush();
        expect(registerRefreshHandler).toHaveBeenCalledTimes(1);
        const handler = registerRefreshHandler.mock.calls[0][1];
        await expect(handler()).resolves.toBe(true);
        expect(refreshApex).toHaveBeenCalledTimes(1);
    });

    it('refreshes when the user comes back to the tab', async () => {
        createComponent();
        getPendingRequirements.emit(GROUPS);
        await flush();
        Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
        await flush();
        expect(refreshApex).toHaveBeenCalledTimes(1);
    });

    it('stops listening once removed from the page', async () => {
        const element = createComponent();
        getPendingRequirements.emit(GROUPS);
        await flush();
        document.body.removeChild(element);
        expect(unregisterRefreshHandler).toHaveBeenCalledTimes(1);
        document.dispatchEvent(new Event('visibilitychange'));
        await flush();
        expect(refreshApex).not.toHaveBeenCalled();
    });

    it('refreshes when the record is saved, but not on the first load', async () => {
        createComponent();
        getPendingRequirements.emit(GROUPS);
        getRecord.emit({ lastModifiedDate: '2026-11-09T10:00:00.000Z' });
        await flush();
        expect(refreshApex).not.toHaveBeenCalled();

        getRecord.emit({ lastModifiedDate: '2026-11-09T10:05:00.000Z' });
        await flush();
        expect(refreshApex).toHaveBeenCalledTimes(1);
    });

    it('says how many conditions are met and labels every status icon', async () => {
        const element = createComponent();
        getPendingRequirements.emit(GROUPS);
        await flush();

        const summaries = Array.from(element.shadowRoot.querySelectorAll('.slds-box .slds-text-body_small')).map((p) => p.textContent);
        expect(summaries).toEqual(['1 of 2 met', '1 of 1 met']);
        const icons = Array.from(element.shadowRoot.querySelectorAll('lightning-icon'));
        expect(icons.every((icon) => icon.alternativeText)).toBe(true);
        expect(icons[0].alternativeText).toBe('c.Field_Transition_Checklist_Pending');
        expect(icons[1].alternativeText).toBe('c.Field_Transition_Checklist_Not_Met');
    });

    it('says when a transition has no requirements', async () => {
        const element = createComponent();
        getPendingRequirements.emit([
            { ...GROUPS[0], transitions: [{ fromValue: 'A', toValue: 'B', allSatisfied: true, conditions: [] }] }
        ]);
        await flush();

        const summary = element.shadowRoot.querySelector('.slds-box .slds-text-body_small');
        expect(summary.textContent).toBe('c.Field_Transition_Checklist_No_Requirements');
    });

    it('shows a condition with nothing to check yet as not applying and leaves it out of the count', async () => {
        const element = createComponent();
        getPendingRequirements.emit([
            {
                ...GROUPS[0],
                transitions: [
                    {
                        fromValue: 'A',
                        toValue: 'B',
                        allSatisfied: true,
                        conditions: [
                            { label: 'An amount', conditionType: 'Parent Field Criteria', satisfied: true, applicable: true },
                            { label: 'A tracking number', conditionType: 'Parent Criteria If Child Exists', satisfied: true, applicable: false }
                        ]
                    }
                ]
            }
        ]);
        await flush();

        const items = element.shadowRoot.querySelectorAll('li');
        const icon = items[1].querySelector('lightning-icon');
        expect(icon.iconName).toBe('utility:dash');
        expect(icon.alternativeText).toBe('c.Field_Transition_Checklist_Not_Applicable');
        expect(items[1].querySelector('span').className).toContain('slds-text-color_weak');
        const summary = element.shadowRoot.querySelector('.slds-box .slds-text-body_small');
        expect(summary.textContent).toBe('1 of 1 met');
    });
});
