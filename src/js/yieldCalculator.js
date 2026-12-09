// SPDX-FileCopyrightText: 2026 Nextcloud cookbook contributors
//
// SPDX-License-Identifier: AGPL-3.0-only OR AGPL-3.0-or-later

/*
    The ingredientFractionRegExp is used to identify fractions in the string.
    This is used to exclude strings that contain fractions from being valid.
*/
const fractionRegExp =
    /^((\d+(?:\s+|(?=[\u00BC-\u00BE\u2150-\u215E])))?(?:([\u00BC-\u00BE\u2150-\u215E])|(\d+)\s*\/\s*(\d+))).*/u;

// Metric amounts are written with decimals, so they are never turned into fractions.
const metricUnitRegExp =
    /^\s*(?:mg|g|gr|kg|ml|cl|dl|l|grams?|kilograms?|millilit(?:er|re)s?|lit(?:er|re)s?)\b/iu;

const kitchenDenominators = [2, 3, 4, 8];

const gcd = (a, b) => (b ? gcd(b, a % b) : a);

/*
    Writes a scaled amount the way it is measured in a kitchen: an exact
    sixteenth stays as it is, anything else goes to the nearest half, third,
    quarter or eighth. Returns null when the amount rounds to zero.
*/
function toKitchenFraction(amount) {
    let wholeNumberPart = Math.floor(amount);
    const rest = amount - wholeNumberPart;
    let numerator = rest * 16;
    let denominator = 16;

    if (!Number.isInteger(numerator)) {
        let smallestError = Infinity;
        kitchenDenominators.forEach((candidate) => {
            const candidateNumerator = Math.round(rest * candidate);
            const error = Math.abs(rest - candidateNumerator / candidate);
            // On a tie the smaller (earlier) denominator wins.
            if (error < smallestError - 1e-9) {
                smallestError = error;
                numerator = candidateNumerator;
                denominator = candidate;
            }
        });
    }

    if (numerator === denominator) {
        wholeNumberPart += 1;
        numerator = 0;
    }
    if (numerator === 0) {
        return wholeNumberPart ? `${wholeNumberPart}` : null;
    }

    const div = gcd(numerator, denominator);
    const fraction = `${numerator / div}/${denominator / div}`;
    return wholeNumberPart ? `${wholeNumberPart} ${fraction}` : fraction;
}

function toDecimal(amount) {
    return amount.toFixed(2).replace(/[.]00$/, '');
}

function isValidIngredientSyntax(ingredient) {
    /*
        The ingredientSyntaxRegExp checks whether the ingredient string starts with a fraction,
        or a whole part and fraction, or a decimal.
        It may optionally have a unit but must be proceeded by a single whitespace and further text.
    */
    const ingredientSyntaxRegExp =
        /^(?:(?:\d+(?:\s|(?=[\u00BC-\u00BE\u2150-\u215E])))?(?:\d+\/\d+|[\u00BC-\u00BE\u2150-\u215E])|\d+(?:\.\d+)?)(?!\s*\p{No})[a-zA-z]*\s.*$/u;

    /*
        The ingredientMultipleSeperatorsRegExp is used to check whether the string contains
        more than one separator (.,) after a number. This is used to exclude strings that
        contain more than one separator from being valid.
    */
    const ingredientMultipleSeparatorsRegExp = /^-?\d+(?:[.,]\d+){2,}.*/;

    /*
        startsWithDoubleHashRegExp checks if the ingredient string begins with "## " followed by any characters.
    */
    const startsWithDoubleHashRegExp = /^## .+$/;

    return (
        startsWithDoubleHashRegExp.test(ingredient) ||
        (ingredientSyntaxRegExp.test(ingredient) &&
            !ingredientMultipleSeparatorsRegExp.test(ingredient))
    );
}

function isIngredientsArrayValid(ingredients) {
    return ingredients.every(isValidIngredientSyntax);
}

function recalculateIngredients(ingredients, currentYield, originalYield) {
    return ingredients.map((ingredient) => {
        if (ingredient.startsWith('## ')) {
            return ingredient;
        }

        if (!Number.isInteger(originalYield) || originalYield < 1) {
            return ingredient;
        }

        const matches = ingredient.match(fractionRegExp);

        // Fraction
        if (matches && isValidIngredientSyntax(ingredient)) {
            const [
                ,
                fractionMatch,
                wholeNumberPartRaw,
                unicodeFractionRaw,
                numeratorRaw,
                denominatorRaw,
            ] = matches;
            const wholeNumberPart = wholeNumberPartRaw
                ? parseInt(wholeNumberPartRaw, 10)
                : 0;
            let numerator = 0;
            let denominator = 0;
            // Unicode fraction
            if (unicodeFractionRaw) {
                [numerator, denominator] = unicodeFractionRaw
                    .normalize('NFKD')
                    .split('\u2044')
                    .map((x) => parseInt(x, 10));
            } else {
                numerator = parseInt(numeratorRaw, 10);
                denominator = parseInt(denominatorRaw, 10);
            }

            const decimalAmount = wholeNumberPart + numerator / denominator;
            const scaledAmount = (decimalAmount / originalYield) * currentYield;
            const newAmount =
                toKitchenFraction(scaledAmount) ?? toDecimal(scaledAmount);

            const newIngredient = ingredient.replace(fractionMatch, newAmount);
            return newIngredient;
        }

        // Decimal
        if (isValidIngredientSyntax(ingredient)) {
            const amountText = ingredient.split(' ')[0];
            const possibleUnit = amountText.replace(/[^a-zA-Z]/g, '');
            const amount = parseFloat(amountText.replace(',', '.'));
            const unitAndIngredient = ingredient.split(' ').slice(1).join(' ');

            // A whole number like "2 tsp" is scaled to kitchen fractions.
            // Decimals like "1.5 l" and metric amounts keep decimals.
            const isWholeNumber = /^\d+[a-zA-Z]*$/.test(amountText);
            const isMetric = metricUnitRegExp.test(
                possibleUnit || unitAndIngredient,
            );
            const scaledAmount = (amount / originalYield) * currentYield;
            const newAmount =
                (isWholeNumber && !isMetric
                    ? toKitchenFraction(scaledAmount)
                    : null) ?? toDecimal(scaledAmount);

            return `${newAmount}${possibleUnit} ${unitAndIngredient}`;
        }

        return ingredient;
    });
}

export default {
    isValidIngredientSyntax,
    isIngredientsArrayValid,
    recalculateIngredients,
};
