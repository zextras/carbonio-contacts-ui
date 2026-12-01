/* eslint-disable @typescript-eslint/no-use-before-define,sonarjs/no-duplicate-string */
/*
 * SPDX-FileCopyrightText: 2023 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import React, { ReactElement, useState } from 'react';

import { faker } from '@faker-js/faker';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { ChipAction } from '@zextras/carbonio-design-system';
import {
	CONTACT_TYPES,
	ContactInputOnChange,
	ContactInputProps,
	ContactInputValue,
	JSNS
} from '@zextras/carbonio-ui-commons';
import { delay, http, HttpResponse } from 'msw';

import { getSetupServer } from '@jest-setup';
import { UserEvent, screen, setupTest } from '@test-setup';
import { createSoapAPIInterceptor } from '@test-utils/network/msw/create-api-interceptor';
import { TESTID_SELECTORS } from 'constants/tests';
import { ContactInput } from 'legacy/integrations/contact-input';
import {
	clickExpandDL,
	createAutocompleteInterceptor,
	createDistributionListChip,
	createGetContactRequestInterceptor,
	createGetDistributionListInterceptor,
	createSimpleChip,
	editInvalidChipAction,
	editValidChipAction,
	generateGroupMemberChip,
	selectAllMembersInDL,
	SELECT_ALL,
	typeAndSelectOptionFromDropdown
} from 'legacy/integrations/tests/mocks';
import { FullAutocompleteRequest, FullAutocompleteResponse } from 'legacy/types/contact';
import {
	GetDistributionListRequest,
	GetDistributionListResponse
} from 'network/api/get-distribution-list';
import { registerFullAutocompleteHandler } from 'tests/msw-handlers/full-autocomplete';
import { registerGetDistributionListHandler } from 'tests/msw-handlers/get-distribution-list';
import { registerGetDistributionListMembersHandler } from 'tests/msw-handlers/get-distribution-list-members';
import { generateDistributionList } from 'tests/utils';

const VALID_EMAIL = 'valid@email.it';
const INVALID_EMAIL = 'invalid@email';

const TRIGGER_ADD_CONTACT_CHARACTER = `,`;

const CUSTOM_ACTION: ChipAction = {
	id: 'custom-action',
	type: 'button',
	icon: 'PeopleOutline',
	onClick: () => undefined
};

describe('Contact input', () => {
	it('should render a textbox', async () => {
		const placeholder = faker.string.alpha();
		setupTest(<ContactInput defaultValue={[]} placeholder={placeholder} orderedAccountIds={[]} />);
		expect(screen.getByRole('textbox', { name: placeholder })).toBeVisible();
	});

	it('should render a dropdown with a contact', async () => {
		const contact = {
			email: faker.internet.email(),
			first: faker.person.firstName(),
			isGroup: false
		};

		const autocompleteInterceptor = createSoapAPIInterceptor<
			FullAutocompleteRequest,
			FullAutocompleteResponse
		>('FullAutocomplete', {
			canBeCached: true,
			match: [contact]
		});

		const { user } = setupTest(<ContactInput defaultValue={[]} orderedAccountIds={[]} />);

		const input = screen.getByRole('textbox');
		await user.type(input, contact.email);
		const dropdown = await screen.findByTestId(TESTID_SELECTORS.dropdownList);
		await autocompleteInterceptor;
		expect(await within(dropdown).findByText(contact.first)).toBeVisible();
		expect(await within(dropdown).findByText(contact.email)).toBeVisible();
	});

	test('should not override previous chip label', async () => {
		const onChangeFn = vi.fn();
		const contact = {
			email: 'simple@chip.it',
			first: 'first name',
			isGroup: false
		};
		const initialChip = createSimpleChip({
			label: 'simple chip',
			email: 'simple@chip.it',
			id: 'simple@chip.it'
		});
		const autocompleteInterceptor = createAutocompleteInterceptor([contact]);

		const { user } = setupTest(
			<ContactInput defaultValue={[initialChip]} orderedAccountIds={[]} onChange={onChangeFn} />
		);
		await typeAndSelectOptionFromDropdown(user, contact.first);
		await autocompleteInterceptor;

		expect(onChangeFn).toHaveBeenCalledWith([
			expect.objectContaining({ label: initialChip.label })
		]);
	});

	it('should render a dropdown with a contact group with an avatar', async () => {
		const contact = {
			display: 'testgroup',
			isGroup: true,
			id: '123'
		};

		const autocompleteInterceptor = createSoapAPIInterceptor<
			FullAutocompleteRequest,
			FullAutocompleteResponse
		>('FullAutocomplete', {
			canBeCached: true,
			match: [contact]
		});

		const { user } = setupTest(<ContactInput defaultValue={[]} orderedAccountIds={[]} />);

		const input = screen.getByRole('textbox');
		await user.type(input, contact.display);
		const dropdown = await screen.findByTestId(TESTID_SELECTORS.dropdownList);
		await autocompleteInterceptor;
		const avatar = await within(dropdown).findByTestId(TESTID_SELECTORS.avatar);
		expect(await within(dropdown).findByText(contact.display)).toBeVisible();
		expect(within(avatar).queryByText('?')).not.toBeInTheDocument();
	});

	it('should call the API 500ms after the last typed character', async () => {
		vi.useFakeTimers();
		const contact = {
			email: faker.internet.email()
		};

		const apiInterceptorSpy = vi.fn();
		createAutocompleteInterceptor([contact]).then(() => {
			apiInterceptorSpy();
		});

		const { user } = setupTest(
			<ContactInput onChange={vi.fn()} defaultValue={[]} orderedAccountIds={[]} />
		);
		const input = screen.getByRole('textbox');
		await act(async () => {
			user.type(input, contact.email);
		});

		await act(async () => {
			vi.advanceTimersByTime(499);
		});

		expect(apiInterceptorSpy).not.toHaveBeenCalled();
		await act(async () => {
			vi.advanceTimersByTime(1);
		});
		expect(apiInterceptorSpy).toHaveBeenCalled();
	});

	it('should not create a chip from the loader shown while the search is running', async () => {
		getSetupServer().use(
			http.post(
				'/service/soap/FullAutocompleteRequest',
				async () => {
					await delay('infinite');
				},
				{ once: true }
			)
		);
		const onChange = vi.fn();
		const { user } = setupTest(
			<ContactInput onChange={onChange} defaultValue={[]} orderedAccountIds={[]} />
		);
		await user.type(screen.getByRole('textbox'), 'abc');
		const dropdown = await screen.findByTestId(TESTID_SELECTORS.dropdownList);
		const loader = await within(dropdown).findByTestId('dropdown-item');
		await user.click(loader);
		expect(onChange).not.toHaveBeenCalled();
	});

	describe('pasting', () => {
		test('a simple email should display it correctly', async () => {
			const { user } = setupTest(<TestableContactInput />);

			await paste(user, screen.getByRole('textbox'), 'bruno@domain.loc');

			expect(await screen.findByText('bruno@domain.loc')).toBeInTheDocument();
		});

		it('a complex string with multiple emails should display them all', async () => {
			const complexText =
				'dan@email.it\n"Invalid"\n<a@valid.email>;\n"Another" <another@valid.it>;\n"not valid" <not@valid>';
			const { user } = setupTest(<TestableContactInput />);

			await paste(user, screen.getByRole('textbox'), complexText);

			expect(await screen.findByText('dan@email.it')).toBeInTheDocument();
			expect(await screen.findByText('a@valid.email')).toBeInTheDocument();
			expect(await screen.findByText('another@valid.it')).toBeInTheDocument();
			expect(await screen.findByText('"Invalid"')).toBeInTheDocument();
			expect(await screen.findByText('"not valid" <not@valid>')).toBeInTheDocument();
			expect(await screen.findAllByTestId('icon: AlertCircleOutline')).toHaveLength(2);
		});
	});

	it('edit a mail from a pasted list of emails should edit only the selected one and keep the others', async () => {
		registerFullAutocompleteHandler([]);
		const complexText = 'dan@email.it\n"Invalid"\n<a@valid.email>;\n"Another" <another@valid.it>';
		const { user } = setupTest(<TestableContactInput />);

		await paste(user, screen.getByRole('textbox'), complexText);

		const invalidChip = getChipWithText('"Invalid"');
		const invalidChipEditButton = within(invalidChip).getAllByRole('button')[0];

		await act(async () => {
			await user.click(invalidChipEditButton);
		});

		expect(await screen.findByText('dan@email.it')).toBeInTheDocument();
		expect(await screen.findByText('a@valid.email')).toBeInTheDocument();
		expect(await screen.findByText('another@valid.it')).toBeInTheDocument();
		expect(screen.queryByText('"Invalid"')).not.toBeInTheDocument();
		expect(screen.getByRole('textbox')).toHaveValue('"Invalid"');
	});

	it('edit a mail from a pasted list of emails and focus out should keep the edited chip', async () => {
		registerFullAutocompleteHandler([]);
		const complexText = 'dan@email.it\n"Invalid"\n<a@valid.email>;\n"Another" <another@valid.it>';
		const { user } = setupTest(<TestableContactInput />);

		await paste(user, screen.getByRole('textbox'), complexText);

		const invalidChip = getChipWithText('"Invalid"');
		const invalidChipEditButton = within(invalidChip).getAllByRole('button')[0];

		await act(async () => {
			await user.click(invalidChipEditButton);
		});

		fireEvent.focusOut(screen.getByRole('textbox'));

		expect(await screen.findByText('dan@email.it')).toBeInTheDocument();
		expect(await screen.findByText('a@valid.email')).toBeInTheDocument();
		expect(await screen.findByText('another@valid.it')).toBeInTheDocument();
		expect(await screen.findByText('"Invalid"')).toBeInTheDocument();
	});

	it('open custom contextmenu with a right click', async () => {
		const { user } = setupTest(<TestableContactInput />);

		await user.rightClick(screen.getByTestId('contact-input'));

		expect(await screen.findByText('Paste')).toBeInTheDocument();
		// we can't test the clipboard paste through context menu because it's not supported by jsdom
	});
	it('should set external contact chips as draggable if drag and drop is enabled', async () => {
		setupTest(
			<ContactInput defaultValue={[createSimpleChip()]} orderedAccountIds={[]} dragAndDropEnabled />
		);

		expect(screen.queryByTestId('default-chip')).toHaveProperty('draggable', true);
	});

	it('should NOT set external contact chips as draggable if drag and drop is disabled', async () => {
		setupTest(
			<ContactInput
				defaultValue={[createSimpleChip()]}
				orderedAccountIds={[]}
				dragAndDropEnabled={false}
			/>
		);
		expect(screen.queryByTestId('default-chip')).toHaveProperty('draggable', false);
	});
	it('should display multiple chips', async () => {
		const dl = createDistributionListChip(VALID_EMAIL);
		const dlInterceptor = createGetDistributionListInterceptor([
			{ id: dl.value.id, name: dl.label }
		]);

		setupTest(
			<ContactInput
				defaultValue={[createSimpleChip({ label: 'Test User' }), dl]}
				orderedAccountIds={[]}
			/>
		);

		await dlInterceptor;

		expect(await screen.findByText('Test User')).toBeVisible();
		expect(await screen.findByText(dl.value.email)).toBeVisible();
	});

	it('should create chip with edit action when chip is created by by pressing enter', async () => {
		const onChange = vi.fn();
		registerFullAutocompleteHandler([]);
		const { user } = setupTest(
			<ContactInput defaultValue={[]} orderedAccountIds={[]} onChange={onChange} />
		);
		await user.type(screen.getByRole('textbox'), VALID_EMAIL);
		await user.keyboard('{Enter}');
		expect(onChange).toHaveBeenCalledWith([
			expect.objectContaining({ actions: [editValidChipAction] })
		]);
	});

	it('should add the typed address as a chip when the input loses focus while its suggestions are shown', async () => {
		const onChange = vi.fn();
		const contact = { email: VALID_EMAIL, first: 'Suggested contact', isGroup: false };
		const autocompleteInterceptor = createAutocompleteInterceptor([contact]);
		const { user } = setupTest(
			<ContactInput defaultValue={[]} orderedAccountIds={[]} onChange={onChange} />
		);
		await user.type(screen.getByRole('textbox'), VALID_EMAIL);
		await autocompleteInterceptor;
		expect(await screen.findByText(contact.first)).toBeVisible();

		fireEvent.focusOut(screen.getByRole('textbox'));

		expect(onChange).toHaveBeenLastCalledWith([
			expect.objectContaining({
				error: false,
				value: expect.objectContaining({ email: VALID_EMAIL })
			})
		]);
	});

	it('should not show the suggestions that arrive after the typed address became a chip', async () => {
		const contact = { email: VALID_EMAIL, first: 'Late contact', isGroup: false };
		const handler = registerFullAutocompleteHandler([contact]);
		const respond = handler.getMockImplementation();
		let releaseResponse: () => void = () => undefined;
		const responseHeld = new Promise<void>((resolve) => {
			releaseResponse = resolve;
		});
		let markResponded: () => void = () => undefined;
		const responded = new Promise<void>((resolve) => {
			markResponded = resolve;
		});
		handler.mockImplementation(async (...args) => {
			await responseHeld;
			const response = await respond?.(...args);
			markResponded();
			return response;
		});
		const onChange = vi.fn();
		const { user } = setupTest(
			<ContactInput defaultValue={[]} orderedAccountIds={[]} onChange={onChange} />
		);
		await user.type(screen.getByRole('textbox'), VALID_EMAIL);
		await waitFor(() => expect(handler).toHaveBeenCalled());

		fireEvent.focusOut(screen.getByRole('textbox'));
		expect(onChange).toHaveBeenLastCalledWith([
			expect.objectContaining({ value: expect.objectContaining({ email: VALID_EMAIL }) })
		]);
		await act(async () => {
			releaseResponse();
			await responded;
			// let the response reach the component
			await new Promise((resolve) => {
				setTimeout(resolve, 0);
			});
		});

		expect(screen.queryByText(contact.first)).not.toBeInTheDocument();
	});

	it('should keep the suggestions of the last search when an older response arrives later', async () => {
		const oldContact = { email: 'old@email.it', first: 'Old result', isGroup: false };
		const newContact = { email: 'new@email.it', first: 'New result', isGroup: false };
		let releaseOldResponse: () => void = () => undefined;
		const oldResponseHeld = new Promise<void>((resolve) => {
			releaseOldResponse = resolve;
		});
		let markOldResponded: () => void = () => undefined;
		const oldResponded = new Promise<void>((resolve) => {
			markOldResponded = resolve;
		});
		const respondWithOld = registerFullAutocompleteHandler([oldContact]).getMockImplementation();
		const handler = registerFullAutocompleteHandler([newContact]);
		const respondWithNew = handler.getMockImplementation();
		handler.mockImplementation(async (info) => {
			if ((await info.request.clone().text()).includes('"name":"o"')) {
				await oldResponseHeld;
				const response = await respondWithOld?.(info);
				markOldResponded();
				return response;
			}
			return respondWithNew?.(info);
		});
		const { user } = setupTest(<ContactInput defaultValue={[]} orderedAccountIds={[]} />);
		await user.type(screen.getByRole('textbox'), 'o');
		await waitFor(() => expect(handler).toHaveBeenCalledTimes(1));
		await user.type(screen.getByRole('textbox'), 'n');
		expect(await screen.findByText(newContact.first)).toBeVisible();

		await act(async () => {
			releaseOldResponse();
			await oldResponded;
			// let the response reach the component
			await new Promise((resolve) => {
				setTimeout(resolve, 0);
			});
		});

		expect(screen.getByText(newContact.first)).toBeVisible();
		expect(screen.queryByText(oldContact.first)).not.toBeInTheDocument();
	});

	it('should hide the suggestions when the search fails', async () => {
		getSetupServer().use(
			http.post('/service/soap/FullAutocompleteRequest', () => HttpResponse.error())
		);
		const { user } = setupTest(<ContactInput defaultValue={[]} orderedAccountIds={[]} />);
		await user.type(screen.getByRole('textbox'), 'abc');
		await waitFor(() =>
			expect(screen.queryByTestId(TESTID_SELECTORS.dropdownList)).not.toBeInTheDocument()
		);
	});

	it('should hide the suggestions when the typed text is deleted', async () => {
		const contact = { email: VALID_EMAIL, first: 'Some contact', isGroup: false };
		registerFullAutocompleteHandler([contact]);
		const { user } = setupTest(<ContactInput defaultValue={[]} orderedAccountIds={[]} />);
		await user.type(screen.getByRole('textbox'), 's');
		expect(await screen.findByText(contact.first)).toBeVisible();
		await user.keyboard('{Backspace}');
		await waitFor(() => expect(screen.queryByText(contact.first)).not.toBeInTheDocument());
	});

	it('should add only the chosen suggestion, not also the typed text', async () => {
		const contact = { email: VALID_EMAIL, first: 'Chosen contact', isGroup: false };
		registerFullAutocompleteHandler([contact]);
		const onChange = vi.fn();
		const { user } = setupTest(
			<ContactInput defaultValue={[]} orderedAccountIds={[]} onChange={onChange} />
		);
		await user.type(screen.getByRole('textbox'), 'chos');
		const target = await screen.findByText(contact.first);
		await user.click(target);
		expect(onChange).toHaveBeenLastCalledWith([
			expect.objectContaining({ value: expect.objectContaining({ email: VALID_EMAIL }) })
		]);
	});

	it('should add only the suggestion highlighted with the arrow keys when Enter is pressed', async () => {
		const first = { email: VALID_EMAIL, first: 'First contact', isGroup: false };
		const second = { email: 'second@example.com', first: 'Second contact', isGroup: false };
		registerFullAutocompleteHandler([first, second]);
		const onChange = vi.fn();
		const { user } = setupTest(
			<ContactInput defaultValue={[]} orderedAccountIds={[]} onChange={onChange} />
		);
		await user.type(screen.getByRole('textbox'), 'cont');
		await screen.findByText(second.first);
		await user.keyboard('{ArrowDown}{ArrowDown}{ArrowUp}{Enter}');
		expect(onChange).toHaveBeenLastCalledWith([
			expect.objectContaining({ value: expect.objectContaining({ email: first.email }) })
		]);
	});

	it('should show the suggestions for the text of a chip when the chip is edited', async () => {
		registerFullAutocompleteHandler([]);
		const { user } = setupTest(<TestableContactInput />);
		await user.type(screen.getByRole('textbox'), VALID_EMAIL);
		await user.keyboard('{Enter}');
		expect(screen.queryByTestId(TESTID_SELECTORS.dropdownList)).not.toBeInTheDocument();

		const contact = { email: VALID_EMAIL, first: 'Suggested contact', isGroup: false };
		const autocompleteInterceptor = createAutocompleteInterceptor([contact]);
		const chipEditButton = within(getChipWithText(VALID_EMAIL)).getAllByRole('button')[0];
		await act(async () => {
			await user.click(chipEditButton);
		});

		expect(screen.getByRole('textbox')).toHaveValue(VALID_EMAIL);
		const request = await autocompleteInterceptor;
		expect(request.AutoCompleteRequest.name).toBe(VALID_EMAIL);
		const dropdown = await screen.findByTestId(TESTID_SELECTORS.dropdownList);
		expect(await within(dropdown).findByText(contact.first)).toBeVisible();
	});

	describe('on simple contact', () => {
		it('renders the chip with the provided label', () => {
			const simpleContact = createSimpleChip({ label: 'AAA' });

			setupTest(<ContactInput defaultValue={[simpleContact]} orderedAccountIds={[]} />);

			expect(screen.getByText('AAA')).toBeVisible();
		});

		it('calls onChange with label equal to firstName if present in autocomplete', async () => {
			const first = 'My name is';
			const interceptor = createAutocompleteInterceptor([{ email: VALID_EMAIL, first }]);
			const onChange = vi.fn();
			const { user } = setupTest(
				<ContactInput onChange={onChange} defaultValue={[]} orderedAccountIds={[]} />
			);
			await typeAndSelectOptionFromDropdown(user, first);
			await interceptor;

			expect(onChange).toHaveBeenCalledWith([expect.objectContaining({ label: first })]);
		});
		it('calls onChange with label equal to email if no other field in autocomplete', async () => {
			const interceptor = createAutocompleteInterceptor([{ email: VALID_EMAIL }]);
			const onChange = vi.fn();
			const { user } = setupTest(
				<ContactInput onChange={onChange} defaultValue={[]} orderedAccountIds={[]} />
			);
			await typeAndSelectOptionFromDropdown(user, VALID_EMAIL);
			await interceptor;

			expect(onChange).toHaveBeenCalledWith([expect.objectContaining({ label: VALID_EMAIL })]);
		});
		it('calls onChange with label equal to fullname if present and no first, last or middle in autocomplete', async () => {
			const interceptor = createAutocompleteInterceptor([
				{ email: VALID_EMAIL, full: 'My fullname' }
			]);
			const onChange = vi.fn();
			const { user } = setupTest(
				<ContactInput onChange={onChange} defaultValue={[]} orderedAccountIds={[]} />
			);
			await typeAndSelectOptionFromDropdown(user, VALID_EMAIL);
			await interceptor;

			expect(onChange).toHaveBeenCalledWith([expect.objectContaining({ label: 'My fullname' })]);
		});
		it('calls onChange with label equal to fullName even if first + middle + last present in autocomplete', async () => {
			const interceptor = createAutocompleteInterceptor([
				{ email: VALID_EMAIL, full: 'My fullname', first: 'first', middle: 'middle', last: 'last' }
			]);
			const onChange = vi.fn();
			const { user } = setupTest(
				<ContactInput onChange={onChange} defaultValue={[]} orderedAccountIds={[]} />
			);
			await typeAndSelectOptionFromDropdown(user, VALID_EMAIL);
			await interceptor;

			expect(onChange).toHaveBeenCalledWith([expect.objectContaining({ label: 'My fullname' })]);
		});

		it('calls onChange with a chip with edit action after selecting a simple contact on the dropdown', async () => {
			const onChange = vi.fn();
			const autocompleteInterceptor = createAutocompleteInterceptor([
				{ email: VALID_EMAIL, isGroup: false }
			]);

			const { user } = setupTest(
				<ContactInput defaultValue={[]} orderedAccountIds={[]} onChange={onChange} />
			);
			await typeAndSelectOptionFromDropdown(user, VALID_EMAIL);
			await autocompleteInterceptor;
			expect(onChange).toHaveBeenCalledWith([
				expect.objectContaining({ actions: [editValidChipAction] })
			]);
		});

		it('uses display when present, ignoring other name fields', async () => {
			const interceptor = createAutocompleteInterceptor([
				{ email: VALID_EMAIL, display: 'Preferred Name', full: 'Full Name', first: 'First' }
			]);
			const onChange = vi.fn();
			const { user } = setupTest(
				<ContactInput onChange={onChange} defaultValue={[]} orderedAccountIds={[]} />
			);
			await typeAndSelectOptionFromDropdown(user, VALID_EMAIL);
			await interceptor;

			expect(onChange).toHaveBeenCalledWith([expect.objectContaining({ label: 'Preferred Name' })]);
		});

		it('uses concatenated first + last when no display or fullName', async () => {
			const interceptor = createAutocompleteInterceptor([
				{ email: VALID_EMAIL, first: 'First', last: 'Last' }
			]);
			const onChange = vi.fn();
			const { user } = setupTest(
				<ContactInput onChange={onChange} defaultValue={[]} orderedAccountIds={[]} />
			);
			await typeAndSelectOptionFromDropdown(user, VALID_EMAIL);
			await interceptor;

			expect(onChange).toHaveBeenCalledWith([expect.objectContaining({ label: 'First Last' })]);
		});

		it('trims whitespace around display before using it', async () => {
			const interceptor = createAutocompleteInterceptor([
				{ email: VALID_EMAIL, display: '   My Name   ' }
			]);
			const onChange = vi.fn();
			const { user } = setupTest(
				<ContactInput onChange={onChange} defaultValue={[]} orderedAccountIds={[]} />
			);
			await typeAndSelectOptionFromDropdown(user, VALID_EMAIL);
			await interceptor;

			expect(onChange).toHaveBeenCalledWith([expect.objectContaining({ label: 'My Name' })]);
		});

		it('ignores empty string fields when concatenating names', async () => {
			const interceptor = createAutocompleteInterceptor([
				{ email: VALID_EMAIL, first: 'First', last: '' }
			]);
			const onChange = vi.fn();
			const { user } = setupTest(
				<ContactInput onChange={onChange} defaultValue={[]} orderedAccountIds={[]} />
			);
			await typeAndSelectOptionFromDropdown(user, VALID_EMAIL);
			await interceptor;

			expect(onChange).toHaveBeenCalledWith([expect.objectContaining({ label: 'First' })]);
		});

		it('displays email if no display, fullName, or name parts', async () => {
			const interceptor = createAutocompleteInterceptor([{ email: 'john.doe@example.com' }]);
			const onChange = vi.fn();
			const { user } = setupTest(
				<ContactInput onChange={onChange} defaultValue={[]} orderedAccountIds={[]} />
			);
			await typeAndSelectOptionFromDropdown(user, 'john.doe@example.com');
			await interceptor;

			expect(onChange).toHaveBeenCalledWith([
				expect.objectContaining({ label: 'john.doe@example.com' })
			]);
		});

		it('should display name from email if no display, fullName, or name parts', async () => {
			const interceptor = createAutocompleteInterceptor([
				{ email: '"John Doe" <john.doe@example.com>' }
			]);
			const onChange = vi.fn();
			const { user } = setupTest(
				<ContactInput onChange={onChange} defaultValue={[]} orderedAccountIds={[]} />
			);
			await typeAndSelectOptionFromDropdown(user, 'john.doe@example.com');
			await interceptor;

			expect(onChange).toHaveBeenCalledWith([expect.objectContaining({ label: 'John Doe' })]);
		});

		it('should show display custom action if provided', async () => {
			const contactChipItem = createSimpleChip();
			registerGetDistributionListHandler(generateDistributionList(contactChipItem));
			setupTest(
				<ContactInput
					defaultValue={[
						{
							...contactChipItem,
							actions: [CUSTOM_ACTION]
						}
					]}
					orderedAccountIds={[]}
				/>
			);

			expect(
				screen.getByRoleWithIcon('button', { icon: `icon: ${CUSTOM_ACTION.icon}` })
			).toBeVisible();
		});
		it('should show remove action on value set from outside', () => {
			setupTest(<ContactInput defaultValue={[createSimpleChip()]} orderedAccountIds={[]} />);
			expect(
				screen.getByRoleWithIcon('button', { icon: TESTID_SELECTORS.icons.close })
			).toBeVisible();
		});
	});

	describe('on distribution list contact', () => {
		it('calls onChange with a chip with edit action after selecting a distribution list on the dropdown', async () => {
			const onChange = vi.fn();
			const autocompleteInterceptor = createAutocompleteInterceptor([
				{ email: VALID_EMAIL, isGroup: true }
			]);

			const { user } = setupTest(
				<ContactInput defaultValue={[]} orderedAccountIds={[]} onChange={onChange} />
			);
			await typeAndSelectOptionFromDropdown(user, VALID_EMAIL);
			await autocompleteInterceptor;
			expect(onChange).toHaveBeenCalledWith([
				expect.objectContaining({ actions: [editValidChipAction] })
			]);
		});

		it('should show distribution list display name in autocomplete dropdown when full name is provided', async () => {
			const distributionListDisplayName = 'MyDistributionList One';
			const distributionListEmail = 'mydist@demo.test.io';
			const autocompleteInterceptor = createAutocompleteInterceptor([
				{
					email: `"${distributionListDisplayName}" <${distributionListEmail}>`,
					full: distributionListDisplayName,
					isGroup: true
				}
			]);

			const { user } = setupTest(<ContactInput defaultValue={[]} orderedAccountIds={[]} />);

			const input = screen.getByRole('textbox');
			await user.type(input, distributionListDisplayName);
			const dropdown = await screen.findByTestId(TESTID_SELECTORS.dropdownList);
			await autocompleteInterceptor;

			expect(await within(dropdown).findByText(distributionListDisplayName)).toBeVisible();
		});

		it('should create chip with display name label when distribution list is selected from autocomplete', async () => {
			const onChange = vi.fn();
			const distributionListDisplayName = 'Sales Team Distribution';
			const distributionListEmail = 'sales-team@demo.test.io';
			const autocompleteInterceptor = createAutocompleteInterceptor([
				{
					email: `"${distributionListDisplayName}" <${distributionListEmail}>`,
					full: distributionListDisplayName,
					isGroup: true
				}
			]);

			const { user } = setupTest(
				<ContactInput defaultValue={[]} orderedAccountIds={[]} onChange={onChange} />
			);

			await typeAndSelectOptionFromDropdown(user, distributionListDisplayName);
			await autocompleteInterceptor;

			expect(onChange).toHaveBeenCalledWith([
				expect.objectContaining({
					label: distributionListDisplayName,
					value: expect.objectContaining({
						type: CONTACT_TYPES.DISTRIBUTION_LIST,
						email: distributionListEmail,
						fullName: distributionListDisplayName
					})
				})
			]);
		});

		it('should fallback to email as label when distribution list has no display name', async () => {
			const onChange = vi.fn();
			const distributionListEmail = 'no-display-name@demo.test.io';
			const autocompleteInterceptor = createAutocompleteInterceptor([
				{
					email: distributionListEmail,
					full: '',
					isGroup: true
				}
			]);

			const { user } = setupTest(
				<ContactInput defaultValue={[]} orderedAccountIds={[]} onChange={onChange} />
			);

			await typeAndSelectOptionFromDropdown(user, distributionListEmail);
			await autocompleteInterceptor;

			expect(onChange).toHaveBeenCalledWith([
				expect.objectContaining({
					label: distributionListEmail,
					value: expect.objectContaining({
						type: CONTACT_TYPES.DISTRIBUTION_LIST,
						email: distributionListEmail
					})
				})
			]);
		});

		it('should show custom action if provided', async () => {
			setupTest(
				<ContactInput
					defaultValue={[
						{
							...createDistributionListChip(VALID_EMAIL),
							actions: [CUSTOM_ACTION]
						}
					]}
					orderedAccountIds={[]}
				/>
			);
			expect(
				screen.getByRoleWithIcon('button', { icon: `icon: ${CUSTOM_ACTION.icon}` })
			).toBeVisible();
		});
		it('should show action to see the members list', async () => {
			setupTest(
				<ContactInput
					defaultValue={[
						{
							...createDistributionListChip(VALID_EMAIL),
							actions: [CUSTOM_ACTION]
						}
					]}
					orderedAccountIds={[]}
				/>
			);
			expect(
				screen.getByRoleWithIcon('button', { icon: TESTID_SELECTORS.icons.expandDL })
			).toBeVisible();
		});
		it('should not show the edit DL action if not provided in defaultValue', async () => {
			setupTest(
				<ContactInput
					defaultValue={[createDistributionListChip(VALID_EMAIL)]}
					orderedAccountIds={[]}
				/>
			);

			expect(
				screen.queryByRoleWithIcon('button', { icon: TESTID_SELECTORS.icons.editDL })
			).not.toBeInTheDocument();
		});
		it('should show remove action on value set from outside', () => {
			setupTest(
				<ContactInput
					defaultValue={[createDistributionListChip(VALID_EMAIL)]}
					orderedAccountIds={[]}
				/>
			);
			expect(
				screen.getByRoleWithIcon('button', { icon: TESTID_SELECTORS.icons.close })
			).toBeVisible();
		});

		it('calls onChange with all member in distribution list', async () => {
			const onChange = vi.fn();

			const getMemberHandler = registerGetDistributionListMembersHandler([
				'dlmember1@test.it',
				'dlmember2@test.it'
			]);
			const getDLInterceptor = createSoapAPIInterceptor<
				GetDistributionListRequest,
				GetDistributionListResponse
			>('GetDistributionList', {
				_jsns: JSNS.ACCOUNT,
				dl: [{ id: '123', name: 'dl@dl.test' }],
				requestId: ''
			});

			const { user } = setupTest(
				<ContactInput
					defaultValue={[createDistributionListChip(VALID_EMAIL)]}
					orderedAccountIds={[]}
					onChange={onChange}
				/>
			);
			await getDLInterceptor;
			await act(() => clickExpandDL(user));
			await getMemberHandler;

			await user.click(screen.getByRole('button', { name: SELECT_ALL }));

			expect(onChange).toHaveBeenCalledWith([
				expect.objectContaining({
					id: 'dlmember1@test.it',
					label: 'dlmember1@test.it',
					value: {
						email: 'dlmember1@test.it',
						id: 'dlmember1@test.it',
						type: 'CONTACT'
					}
				}),
				expect.objectContaining({
					id: 'dlmember2@test.it',
					label: 'dlmember2@test.it',
					value: {
						email: 'dlmember2@test.it',
						id: 'dlmember2@test.it',
						type: 'CONTACT'
					}
				})
			]);
		});

		it('should keep the previous simple chips after expanding a distribution list chip', async () => {
			const onChangeFn = vi.fn();
			const simpleChip = createSimpleChip({ label: 'simple chip', email: 'simple-chip@email.it' });
			const dlChip = createDistributionListChip('distribution-list@email.it');
			registerGetDistributionListMembersHandler(['dlmail1@email.test']);
			const dlInterceptor = createGetDistributionListInterceptor([
				{ id: dlChip.value.id, name: dlChip.label }
			]);

			const { user } = setupTest(
				<ContactInput
					defaultValue={[simpleChip, dlChip]}
					orderedAccountIds={[]}
					onChange={onChangeFn}
				/>
			);
			await dlInterceptor;
			await clickExpandDL(user);
			const selectAllButton = await screen.findByRole('button', { name: SELECT_ALL });
			await user.click(selectAllButton);

			expect(onChangeFn).toHaveBeenCalledWith([
				simpleChip,
				expect.objectContaining({
					id: 'dlmail1@email.test',
					label: 'dlmail1@email.test',
					value: { email: 'dlmail1@email.test', id: 'dlmail1@email.test', type: 'CONTACT' }
				})
			]);
		});
		it('should keep other distribution list chips after expanding a distribution list chip', async () => {
			const onChangeFn = vi.fn();
			const dl1Chip = createDistributionListChip('dl1@email.it');
			const dl2Chip = createDistributionListChip('dl2@email.it');
			const dlInterceptor = createGetDistributionListInterceptor([
				{ id: dl2Chip.value.id, name: dl2Chip.label }
			]);

			registerGetDistributionListMembersHandler(['memberFromDl2@email.test']);

			const { user } = setupTest(
				<ContactInput
					defaultValue={[dl1Chip, dl2Chip]}
					orderedAccountIds={[]}
					onChange={onChangeFn}
				/>
			);
			await dlInterceptor;
			const distributionListChips = await screen.findAllByTestId('distribution-list-chip');
			const distributionListChip2 = distributionListChips[1];
			await clickExpandDL(user, distributionListChip2);

			await selectAllMembersInDL(user);

			expect(onChangeFn).toHaveBeenCalledWith([
				dl1Chip,
				expect.objectContaining({
					id: 'memberFromDl2@email.test',
					label: 'memberFromDl2@email.test',
					value: {
						email: 'memberFromDl2@email.test',
						id: 'memberFromDl2@email.test',
						type: CONTACT_TYPES.CONTACT
					}
				})
			]);
		});
		it('should create DL member chip with edit action when after selecting all addresses in DL', async () => {
			const onChange = vi.fn();
			const dl = createDistributionListChip('dltest@test.com');
			const dlInterceptor = createGetDistributionListInterceptor([
				{ id: dl.value.email, name: dl.value.email }
			]);
			const getMembers = registerGetDistributionListMembersHandler(['member1@test.com']);

			const { user } = setupTest(
				<ContactInput defaultValue={[dl]} orderedAccountIds={[]} onChange={onChange} />
			);
			await dlInterceptor;
			await clickExpandDL(user);
			await selectAllMembersInDL(user);

			expect(getMembers).toHaveBeenCalledTimes(1);
			expect(onChange).toHaveBeenCalledWith([
				expect.objectContaining({
					id: 'member1@test.com',
					label: 'member1@test.com',
					actions: [editValidChipAction]
				})
			]);
		});
	});

	describe('on invalid contact', () => {
		const INVALID_CHIP = createSimpleChip({ email: INVALID_EMAIL });
		it('should show remove action on value set from outside', () => {
			setupTest(<ContactInput defaultValue={[INVALID_CHIP]} orderedAccountIds={[]} />);
			expect(
				screen.getByRoleWithIcon('button', { icon: TESTID_SELECTORS.icons.close })
			).toBeVisible();
		});
		it('should not show edit action if invalid contact is set from outside and actions not provided', () => {
			setupTest(<ContactInput defaultValue={[INVALID_CHIP]} orderedAccountIds={[]} />);
			expect(
				screen.queryByRoleWithIcon('button', { icon: TESTID_SELECTORS.icons.editChip })
			).not.toBeInTheDocument();
		});
		it('should call onChange with a chip with edit action if an invalid contact is added by typing', async () => {
			const onChange = vi.fn();
			const { user } = setupTest(
				<ContactInput defaultValue={[]} orderedAccountIds={[]} onChange={onChange} />
			);
			await act(async () => {
				await user.type(screen.getByRole('textbox'), INVALID_EMAIL);
			});
			await act(async () => {
				await user.type(screen.getByRole('textbox'), TRIGGER_ADD_CONTACT_CHARACTER);
			});
			expect(onChange).toHaveBeenCalledWith([
				expect.objectContaining({ actions: [editInvalidChipAction] })
			]);
		});
		it('should create an invalid chip with edit action after selecting a contact with invalid email from the dropdown', async () => {
			const onChange = vi.fn();
			const autocompleteInterceptor = createAutocompleteInterceptor([{ email: INVALID_EMAIL }]);

			const { user } = setupTest(
				<ContactInput defaultValue={[]} orderedAccountIds={[]} onChange={onChange} />
			);
			await typeAndSelectOptionFromDropdown(user, INVALID_EMAIL);
			await autocompleteInterceptor;
			expect(onChange).toHaveBeenCalledWith([
				expect.objectContaining({ actions: [editInvalidChipAction] })
			]);
		});
	});

	describe('on group selection', () => {
		it('should call onChange passing the members of the selected group', async () => {
			const onChange = vi.fn();
			const GROUP_NAME = 'GROUP_NAME';
			const autocompleteInterceptor = createAutocompleteInterceptor([
				{ display: GROUP_NAME, isGroup: true, id: 'id-1' }
			]);

			const groupMember1 = 'test1@test.com';
			const groupMember2 = 'test2@test.com';
			const groupMember3 = 'test3@test.com';
			const createGetContactInterceptor = createGetContactRequestInterceptor([
				{
					id: '5539',
					l: '7',
					d: 1732210444000,
					rev: 23712,
					fileAsStr: 'Test',
					_attrs: {
						nickname: 'Test Group',
						fullName: 'Test Group',
						type: 'group'
					},
					m: [
						{
							type: 'I',
							value: groupMember1
						},
						{
							type: 'I',
							value: groupMember2
						},
						{
							type: 'I',
							value: groupMember3
						}
					]
				}
			]);

			const { user } = setupTest(
				<ContactInput defaultValue={[]} orderedAccountIds={[]} onChange={onChange} />
			);

			await typeAndSelectOptionFromDropdown(user, GROUP_NAME);
			await autocompleteInterceptor;
			await createGetContactInterceptor;
			await waitFor(() => {
				expect(onChange).toHaveBeenCalledTimes(2);
				const lastCallArgs = onChange.mock.lastCall![0];
				expect(lastCallArgs).toEqual([
					generateGroupMemberChip(groupMember1),
					generateGroupMemberChip(groupMember2),
					generateGroupMemberChip(groupMember3)
				]);
			});
		});

		it('should not remove existing users/dl after adding a group', async () => {
			const onChange = vi.fn();
			const GROUP_NAME = 'GROUP_NAME';
			const autocompleteInterceptor = createAutocompleteInterceptor([
				{ display: GROUP_NAME, isGroup: true, id: 'id-1' }
			]);

			const groupMember1 = 'test1@test.com';
			const groupMember2 = 'test2@test.com';
			const groupMember3 = 'test3@test.com';
			const createGetContactInterceptor = createGetContactRequestInterceptor([
				{
					id: '5539',
					l: '7',
					d: 1732210444000,
					rev: 23712,
					fileAsStr: 'Test',
					_attrs: {
						nickname: 'Test Group',
						fullName: 'Test Group',
						type: 'group'
					},
					m: [
						{
							type: 'I',
							value: groupMember1
						},
						{
							type: 'I',
							value: groupMember2
						},
						{
							type: 'I',
							value: groupMember3
						}
					]
				}
			]);

			const simpleChip = createSimpleChip();
			const distributionListChip = createDistributionListChip(VALID_EMAIL);
			const { user } = setupTest(
				<ContactInput
					defaultValue={[simpleChip, distributionListChip]}
					orderedAccountIds={[]}
					onChange={onChange}
				/>
			);

			await typeAndSelectOptionFromDropdown(user, GROUP_NAME);
			await autocompleteInterceptor;
			await createGetContactInterceptor;
			await waitFor(() => {
				expect(onChange).toHaveBeenCalledTimes(2);
				const lastCallArgs = onChange.mock.lastCall![0];
				expect(lastCallArgs).toEqual([
					expect.objectContaining(simpleChip),
					expect.objectContaining(distributionListChip),
					expect.objectContaining(generateGroupMemberChip(groupMember1)),
					expect.objectContaining(generateGroupMemberChip(groupMember2)),
					expect.objectContaining(generateGroupMemberChip(groupMember3))
				]);
			});
		});
	});

	describe('chip label factory', () => {
		it('should be called and its return value should be displayed as the chip label', async () => {
			const first = 'My name is';
			const label = faker.word.noun();
			const chipLabelFactory = vi.fn().mockReturnValue(label);
			createAutocompleteInterceptor([{ email: VALID_EMAIL, first }]);

			const { user } = setupTest(<TestableContactInput chipLabelFactory={chipLabelFactory} />);
			await typeAndSelectOptionFromDropdown(user, first);
			const chip = screen.getByTestId(TESTID_SELECTORS.contactInputChip);

			expect(chipLabelFactory).toHaveBeenCalledWith(
				expect.objectContaining({
					email: VALID_EMAIL
				}),
				expect.any(String)
			);
			expect(within(chip).getByText(label)).toBeVisible();
		});
	});
});

function TestableContactInput(props: Partial<ContactInputProps>): ReactElement {
	const [defaultValue, setDefaultValue] = useState<ContactInputValue>([]);

	const onChange: ContactInputOnChange = (value) => {
		setDefaultValue([...defaultValue, ...value]);
	};

	return (
		<ContactInput
			{...props}
			defaultValue={props.defaultValue ?? defaultValue}
			onChange={props.onChange ?? onChange}
		/>
	);
}

async function paste(user: UserEvent, element: HTMLElement, text: string): Promise<void> {
	await user.click(element);
	await act(async () => {
		await user.paste({
			getData: () => text
		} as unknown as DataTransfer);
	});
}

function getChipWithText(text: string): HTMLElement {
	const chips = screen.queryAllByTestId('default-chip');
	const invalidChip = chips.find((chip) => within(chip).queryByText(text, { exact: false }));
	if (!invalidChip) throw new Error(`Chip not found with text: ${text}`);
	return invalidChip;
}
