package com.reactnativestripesdk.utils

class PostalCodeUtilities {
  companion object {
    fun isValidGlobalPostalCodeCharacter(c: Char): Boolean =
      Character.isLetterOrDigit(c) || c.isWhitespace() || c == '-'

    fun isValidUsPostalCodeCharacter(c: Char): Boolean = Character.isDigit(c) || c.isWhitespace() || c == '-'
  }
}
